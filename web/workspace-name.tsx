import { useMutation, useQueryClient } from "@tanstack/react-query";
import { api } from "./api";

export function WorkspaceName({ name }: { name: string }) {
  const client = useQueryClient();
  const save = useMutation({
    mutationFn: (value: FormDataEntryValue | null) => api("workspace", { name: value }),
    onSuccess: () => client.invalidateQueries({ queryKey: ["workspace"] }),
  });
  return (
    <section id="workspace-name">
      <form
        onSubmit={(event) => {
          event.preventDefault();
          save.mutate(new FormData(event.currentTarget).get("name"));
        }}
      >
        <label>
          Workspace name
          <input name="name" defaultValue={name} required maxLength={48} />
        </label>
        <button disabled={save.isPending}>Save name</button>
        {save.isError && <p role="alert">{save.error.message}</p>}
        {save.isSuccess && <output>Workspace name saved</output>}
      </form>
    </section>
  );
}
