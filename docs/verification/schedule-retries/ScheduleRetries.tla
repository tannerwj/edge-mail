-------------------------- MODULE ScheduleRetries --------------------------
EXTENDS Naturals, Sequences

CONSTANT Guarded, Times, MaxRequests
VARIABLES due, revision, requests, staleChange

Request == [original: Times, target: Times, base: 0..(2 * MaxRequests),
            remaining: 0..2]

Init ==
  /\ due = 1
  /\ revision = 0
  /\ requests = << >>
  /\ staleChange = FALSE


\* The schedule editor reads the current time/version and submits a change.
\* The same payload can arrive twice after a lost response.
Submit(target) ==
  /\ Len(requests) < MaxRequests
  /\ target # due
  /\ requests' = Append(requests, [original |-> due, target |-> target,
                                   base |-> revision, remaining |-> 2])
  /\ UNCHANGED <<due, revision, staleChange>>

\* rescheduleSend: validate and apply the precondition in one database write.
\* An acknowledged identical retry in the guarded protocol is a read.
Deliver(i) ==
  LET request == requests[i]
      changes == IF Guarded THEN request.base = revision
                 ELSE request.original = due \/ request.target = due
  IN /\ request.remaining > 0
     /\ requests' = [requests EXCEPT ![i].remaining = @ - 1]
     /\ due' = IF changes THEN request.target ELSE due
     /\ revision' = IF changes /\ due # request.target THEN revision + 1 ELSE revision
     /\ staleChange' = IF changes /\ request.base # revision /\ due # request.target
                         THEN TRUE ELSE staleChange

Next == (\E target \in Times: Submit(target))
        \/ (\E i \in DOMAIN requests: Deliver(i))
Spec == Init /\ [][Next]_<<due, revision, requests, staleChange>>
TypeOK == /\ due \in Times
          /\ revision \in 0..(2 * MaxRequests)
          /\ requests \in Seq(Request)
          /\ Len(requests) <= MaxRequests
          /\ staleChange \in BOOLEAN
NewerChoiceStays == ~staleChange
=============================================================================
