---------------------------- MODULE PatientWorkflow ----------------------------
(*
  Formal specification of the Ascertain Health patient record lifecycle,
  optimistic concurrency control, clinical note referential integrity,
  and clinical summary consistency.

  Verified exhaustively using `everystate` (Rust TLA+ model checker).
*)

EXTENDS Naturals, FiniteSets

CONSTANTS
    PatientIds,     \* Finite set of possible patient IDs (e.g., {"p1", "p2"})
    NoteIds,        \* Finite set of possible clinical note IDs (e.g., {"n1", "n2"})
    Clinicians,     \* Finite set of concurrent clinicians (e.g., {"c1", "c2"})
    MaxVersion      \* Upper bound on optimistic lock versions for finite state space

Statuses == {"active", "follow_up", "critical", "inactive"}

VARIABLES
    patients,       \* Set of currently active (non-deleted) patient IDs
    status,         \* Function: patients -> Statuses
    version,        \* Function: patients -> 1..MaxVersion (optimistic lock)
    notes,          \* Function: subset of NoteIds -> PatientIds (owner mapping)
    summaries,      \* Function: subset of PatientIds -> 1..MaxVersion (synthesized version)
    readVersion     \* Function: Clinicians -> [patient: PatientIds \cup {"none"}, ver: 0..MaxVersion]

vars == <<patients, status, version, notes, summaries, readVersion>>

-----------------------------------------------------------------------------
\* Initial State

Init ==
    /\ patients = {}
    /\ status = [p \in {} |-> "active"]
    /\ version = [p \in {} |-> 1]
    /\ notes = [n \in {} |-> "none"]
    /\ summaries = [p \in {} |-> 1]
    /\ readVersion = [c \in Clinicians |-> [patient |-> "none", ver |-> 0]]

-----------------------------------------------------------------------------
\* Helper to remove keys from a function domain
RestrictDomain(f, S) == [x \in (DOMAIN f) \cap S |-> f[x]]

-----------------------------------------------------------------------------
\* Actions

\* 1. Create a new patient record (starts at version 1, status "active")
CreatePatient(p) ==
    /\ p \in PatientIds
    /\ p \notin patients
    /\ patients' = patients \cup {p}
    /\ status' = [x \in patients' |-> IF x = p THEN "active" ELSE status[x]]
    /\ version' = [x \in patients' |-> IF x = p THEN 1 ELSE version[x]]
    /\ UNCHANGED <<notes, summaries, readVersion>>

\* 2. Clinician reads a patient's current version prior to editing
ClinicianRead(c, p) ==
    /\ c \in Clinicians
    /\ p \in patients
    /\ readVersion' = [readVersion EXCEPT ![c] = [patient |-> p, ver |-> version[p]]]
    /\ UNCHANGED <<patients, status, version, notes, summaries>>

\* 3. Optimistic-locked patient status update (succeeds iff readVersion matches current version)
UpdatePatientStatus(c, p, newStatus) ==
    /\ c \in Clinicians
    /\ p \in patients
    /\ newStatus \in Statuses
    /\ readVersion[c].patient = p
    /\ readVersion[c].ver = version[p]
    /\ version[p] < MaxVersion
    /\ status' = [status EXCEPT ![p] = newStatus]
    /\ version' = [version EXCEPT ![p] = version[p] + 1]
    /\ readVersion' = [readVersion EXCEPT ![c] = [patient |-> "none", ver |-> 0]]
    /\ UNCHANGED <<patients, notes, summaries>>

\* 4. Stale concurrent edit is rejected (409 Conflict) — database state unchanged
RejectStaleUpdate(c, p) ==
    /\ c \in Clinicians
    /\ p \in patients
    /\ readVersion[c].patient = p
    /\ readVersion[c].ver /= version[p]
    /\ readVersion' = [readVersion EXCEPT ![c] = [patient |-> "none", ver |-> 0]]
    /\ UNCHANGED <<patients, status, version, notes, summaries>>

\* 5. Attach a clinical note to an existing patient
AddNote(n, p) ==
    /\ n \in NoteIds
    /\ n \notin DOMAIN notes
    /\ p \in patients
    /\ notes' = [x \in (DOMAIN notes) \cup {n} |-> IF x = n THEN p ELSE notes[x]]
    /\ UNCHANGED <<patients, status, version, summaries, readVersion>>

\* 6. Delete a clinical note
DeleteNote(n) ==
    /\ n \in DOMAIN notes
    /\ notes' = RestrictDomain(notes, (DOMAIN notes) \ {n})
    /\ UNCHANGED <<patients, status, version, summaries, readVersion>>

\* 7. Synthesize a clinical summary for an existing patient at its current version
GenerateSummary(p) ==
    /\ p \in patients
    /\ summaries' = [x \in (DOMAIN summaries) \cup {p} |-> IF x = p THEN version[p] ELSE summaries[x]]
    /\ UNCHANGED <<patients, status, version, notes, readVersion>>

\* 8. Delete a patient and atomically cascade-delete all attached notes and summaries
DeletePatient(p) ==
    /\ p \in patients
    /\ LET remainingPatients == patients \ {p}
           remainingNotes == {n \in DOMAIN notes : notes[n] /= p}
       IN
        /\ patients' = remainingPatients
        /\ status' = RestrictDomain(status, remainingPatients)
        /\ version' = RestrictDomain(version, remainingPatients)
        /\ notes' = RestrictDomain(notes, remainingNotes)
        /\ summaries' = RestrictDomain(summaries, remainingPatients)
        /\ UNCHANGED <<readVersion>>

-----------------------------------------------------------------------------
\* Next-State Relation

Next ==
    \/ \E p \in PatientIds : CreatePatient(p)
    \/ \E c \in Clinicians, p \in PatientIds : ClinicianRead(c, p)
    \/ \E c \in Clinicians, p \in PatientIds, s \in Statuses : UpdatePatientStatus(c, p, s)
    \/ \E c \in Clinicians, p \in PatientIds : RejectStaleUpdate(c, p)
    \/ \E n \in NoteIds, p \in PatientIds : AddNote(n, p)
    \/ \E n \in NoteIds : DeleteNote(n)
    \/ \E p \in PatientIds : GenerateSummary(p)
    \/ \E p \in PatientIds : DeletePatient(p)

Spec == Init /\ [][Next]_vars

-----------------------------------------------------------------------------
\* Safety Invariants

TypeInvariant ==
    /\ patients \subseteq PatientIds
    /\ DOMAIN status = patients
    /\ DOMAIN version = patients
    /\ \A p \in patients : status[p] \in Statuses
    /\ \A p \in patients : version[p] \in 1..MaxVersion
    /\ DOMAIN notes \subseteq NoteIds
    /\ DOMAIN summaries \subseteq patients

\* Referential integrity: no clinical note may ever reference a deleted/non-existent patient
NoOrphanedNotes ==
    \A n \in DOMAIN notes : notes[n] \in patients

\* Optimistic locking invariant: every active patient has version >= 1
PositiveVersions ==
    \A p \in patients : version[p] >= 1

\* Summary consistency: no summary exists for a deleted patient, and its version never exceeds current
SummaryConsistency ==
    \A p \in DOMAIN summaries :
        /\ p \in patients
        /\ summaries[p] <= version[p]

=============================================================================
