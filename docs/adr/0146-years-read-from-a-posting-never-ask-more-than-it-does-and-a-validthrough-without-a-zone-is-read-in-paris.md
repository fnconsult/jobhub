# Years read from a posting never ask more than it does, and a validThrough without a zone is read in Paris

Status: accepted (issue #1358, PR #1362). Reuses ADR-0144 (a stated posting's fields).

Reading a stated posting's salary, contract type, experience and dates (`packages/shared/src/page-reading/job-posting.ts`, `requiredYearsIn` in `match-score`) forced two choices where the posting is ambiguous.

## Decision

- **Required years never exceed the posting's.** A range (« 5 à 8 ans », « 5-8 years ») gives its lower end, and `monthsOfExperience` is rounded down (18 months give 1 year). Rounding up would mark a Candidate short of an experience the posting does not ask for. Years are read sentence by sentence, so « Mission de 2 ans » elsewhere is not the experience asked; the 25-year cap stays.
- **A `validThrough` time with no zone is read in Europe/Paris**, a date alone meaning the end of that day in Paris (the platform's day is the Paris day). `datePosted` keeps `parseStatedDate`'s rule, UTC when no zone is given, as before; a space before the time reads like the `T` form.
- **What the domain cannot hold is left out, not forced.** No salary per hour, day or week (`SalaryRange` is gross annual), no contract type for internship or work-study (`CONTRACT_TYPES` has none).
