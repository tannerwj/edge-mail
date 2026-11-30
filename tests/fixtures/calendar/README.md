# Calendar fixtures

These fixtures adapt public vendor samples to fictional addresses, event names, and dates so they can run through the local Email Routing harness.

- `google.ics` retains the Google Calendar REQUEST structure, recurrence and attendee parameter folding seen in a published invitation. `cancel.ics` is the corresponding higher-sequence cancellation. [Google Calendar invite in the Eclipse mailing-list archive](https://www.eclipse.org/lists/data-dev/msg00200.html)
- `outlook.ics` retains Microsoft's Exchange request layout and Windows timezone definition and targets a moved occurrence. [Microsoft Exchange meeting request example](https://learn.microsoft.com/en-us/previous-versions/office/developer/exchange-server-interoperability-guidance/hh428684%28v%3Dexchg.140%29)
- `apple-auckland.ics` adapts an iCal-generated request with an embedded timezone, a folded attendee, and an escaped location. `apple.ics` adds a synthetic all-day event and alarm-removal case. [Apple iCal invitation in Mozilla's bug tracker](https://bugzilla.mozilla.org/show_bug.cgi?id=351997)
