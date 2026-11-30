import { RpcTarget } from "cloudflare:workers";
import { createHash } from "node:crypto";
import * as z from "zod/mini";
import { Problem, type Bindings } from "../env";
import { type Credential, permits } from "./grants";
import { catalog } from "./catalog";
import { operationFields, operationSignature, requiredFields } from "./operation-info";
import { executeOperation } from "./operations";

const maxBytes = 262144;
const size = (input: unknown) => new TextEncoder().encode(JSON.stringify(input)).length;
type Result = { call: number; operation: string; ok: boolean; result?: unknown; error?: string };
type Run = {
  calls: number;
  active: number;
  writing: boolean;
  closed: boolean;
  completions: string[];
  pending: Set<Promise<unknown>>;
  results: Result[];
  resultBytes: number;
};
const argsSchema = z.record(z.string(), z.unknown());
class MailBridge extends RpcTarget {
  #invoke: (name: string, args: unknown) => Promise<unknown>;
  constructor(dispatch: (name: string, args: unknown) => Promise<unknown>) {
    super();
    this.#invoke = dispatch;
  }
  async callTool(name: string, args: unknown) {
    return this.#invoke(name, args);
  }
}
function callInput(c: Credential, state: Run, name: string, args: unknown) {
  const op = catalog.find((e) => e.name === name);
  if (!op || !permits(c.scopes, op.scope)) throw new Problem(403, "Operation unavailable");
  if (op.write && state.writing)
    throw new Problem(409, "Await each write before starting the next");
  if (size(args) > 65536) throw new Problem(413, "Operation arguments exceed 64 KiB");
  const parsed = argsSchema.safeParse(args);
  if (!parsed.success) throw new Problem(400, "Provide operation arguments as an object");
  return { op, input: parsed.data };
}
function invoke(
  env: Bindings,
  c: Credential,
  state: Run,
  dry: boolean,
  name: string,
  args: unknown,
) {
  if (state.closed || state.calls >= 25 || state.active >= 4)
    throw new Problem(429, "Execution limit reached");
  const call = ++state.calls;
  const { op, input } = validateCall(c, state, call, name, args);
  return runCall(env, c, state, { dry, call, op, input });
}
function validateCall(c: Credential, state: Run, call: number, name: string, args: unknown) {
  try {
    return callInput(c, state, name, args);
  } catch (error) {
    const message = error instanceof Problem ? error.message : "Invalid operation arguments";
    state.results.push({ call, operation: name.slice(0, 80), ok: false, error: message });
    throw Error(message, { cause: error });
  }
}
function runCall(
  env: Bindings,
  c: Credential,
  state: Run,
  callInfo: {
    dry: boolean;
    call: number;
    op: (typeof catalog)[number];
    input: Record<string, unknown>;
  },
) {
  const { dry, call, op, input } = callInfo;
  const name = op.name;
  state.active++;
  if (op.write) state.writing = true;
  const pending = executeOperation(env, c, name, input, dry)
    .then((result) => {
      if (op.write && !dry && input.dry_run !== true) state.completions.push(name);
      const bytes = size(result ?? null);
      const keep = state.resultBytes + bytes <= maxBytes;
      state.results.push({
        call,
        operation: name,
        ok: true,
        ...(keep ? { result: result ?? null } : { error: "Result exceeded retained batch size" }),
      });
      if (keep) state.resultBytes += bytes;
      if (bytes > maxBytes) throw new Problem(413, "Operation result exceeds 256 KiB");
      return result;
    })
    .catch((error: unknown) => {
      const message = error instanceof Problem ? error.message : "Operation failed";
      if (!state.results.some((result) => result.call === call))
        state.results.push({ call, operation: name, ok: false, error: message });
      throw Error(message);
    })
    .finally(() => {
      state.active--;
      if (op.write) state.writing = false;
      state.pending.delete(pending);
    });
  state.pending.add(pending);
  return pending;
}
const harness = `
import {WorkerEntrypoint} from "cloudflare:workers";
import run from "./snippet.js";
export default class MailProgram extends WorkerEntrypoint {
  async evaluate(mode,bridge,operations){
    const logs=[];let used=0;
    const log=(...values)=>{if(logs.length>=50 || used>=8192)return;const line=values.map(v=>typeof v==="string"?v:JSON.stringify(v)).join(" ").slice(0,8192-used);used+=line.length;logs.push(line);};
    const console=Object.freeze({log,info:log,warn:log,error:log});
    const mail=bridge?new Proxy(Object.create(null),{get:(_,key)=>typeof key==="string" && key!=="then" ? (args={})=>bridge.callTool(key,args):undefined}):undefined;
    try{
      const result=await run(mail,operations,console);
      const text=JSON.stringify({result:result??null,logs});
      if(new TextEncoder().encode(text).length>262144)throw Error("Result exceeds 256 KiB");
      return {ok:true,text};
    }catch(e){return {ok:false,text:String(e?.message||"Program failed").slice(0,1000)};}
  }
}`;
const outcome = z.object({ ok: z.boolean(), text: z.string() });
export async function runCode(
  env: Bindings,
  c: Credential,
  mode: "search" | "execute",
  input: Record<string, unknown>,
) {
  const code = input.code;
  if (typeof code !== "string" || !code.trim() || new TextEncoder().encode(code).length > 16384)
    throw new Problem(400, "Provide up to 16 KiB of code");
  const entries = catalog
    .filter((e) => permits(c.scopes, e.scope))
    .map((e) => ({
      ...e,
      access: e.write ? "write" : "read",
      signature: operationSignature(e),
      input: e.fields,
      parameters: operationFields(e),
      required: requiredFields(e),
    }));
  const state: Run = {
    calls: 0,
    active: 0,
    writing: false,
    closed: false,
    completions: [],
    pending: new Set(),
    results: [],
    resultBytes: 0,
  };
  const bridge =
    mode === "search"
      ? null
      : new MailBridge((name, args) => invoke(env, c, state, input.dry_run === true, name, args));
  const id = createHash("sha256").update(mode).update("\0").update(code).digest("hex");
  await env.DB.prepare(
    "INSERT INTO agent_code_usage(day,digest,calls) VALUES(date('now'),?,1) ON CONFLICT(day,digest) DO UPDATE SET calls=calls+1",
  )
    .bind(id)
    .run();
  // A fresh isolate prevents a cached snippet from retaining mail between grants or invocations.
  const worker = env.LOADER.load({
    compatibilityDate: "2026-11-19",
    mainModule: "main.js",
    modules: {
      "main.js": harness,
      "snippet.js":
        "export default async function(mail,operations,console){return await (" +
        code +
        ")(mail,operations,console);}",
    },
    globalOutbound: null,
    limits: { cpuMs: 1000, subRequests: 26 },
  });
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    const entry = worker.getEntrypoint(),
      method = Reflect.get(Object(entry), "evaluate");
    const deadline = new Promise<never>((_, reject) => {
      timer = setTimeout(() => {
        state.closed = true;
        reject(Error("30 second execution limit"));
      }, 30000);
    });
    const out = outcome.parse(
      await Promise.race([Reflect.apply(method, entry, [mode, bridge, entries]), deadline]),
    );
    if (!out.ok) throw Error(out.text);
    await finishCalls(state);
    return { isError: false, ...JSON.parse(out.text), calls: state.calls, results: ordered(state) };
  } catch (e) {
    await finishCalls(state);
    return {
      isError: true,
      error: e instanceof Error ? e.message : "Execution failed",
      calls: state.calls,
      completed_writes: state.completions,
      results: ordered(state),
    };
  } finally {
    clearTimeout(timer);
  }
}

function ordered(state: Run) {
  return state.results.sort((a, b) => a.call - b.call);
}
async function finishCalls(state: Run) {
  state.closed = true;
  await Promise.allSettled(state.pending);
}
