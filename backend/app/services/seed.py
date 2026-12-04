"""Deterministic, realistic clinical database seeder (120 patients + notes)."""

import random
from datetime import UTC, date, datetime, timedelta

from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.models.patient import (
    VISIT_CATEGORIES,
    BloodType,
    NoteCategory,
    Patient,
    PatientNote,
    PatientStatus,
)

FIRST_NAMES = [
    "Elena",
    "Marcus",
    "Priya",
    "Daniel",
    "Sofia",
    "Liam",
    "Amara",
    "Noah",
    "Mei",
    "Gabriel",
    "Hannah",
    "Mateo",
    "Aisha",
    "Lucas",
    "Clara",
    "Ethan",
    "Nadia",
    "Owen",
    "Yuki",
    "Samuel",
    "Zara",
    "Caleb",
    "Isabella",
    "Julian",
    "Rohan",
    "Grace",
    "Victor",
    "Layla",
    "Henry",
    "Naomi",
    "Sebastian",
    "Maya",
    "Arthur",
    "Camila",
    "David",
    "Tessa",
    "Adrian",
    "Kira",
    "Nathan",
    "Eleanor",
]

LAST_NAMES = [
    "Vance",
    "Okafor",
    "Patel",
    "Kowalski",
    "Morales",
    "Chen",
    "Lindqvist",
    "Al-Mansoor",
    "Bennett",
    "Takahashi",
    "Haddad",
    "Sullivan",
    "Reyes",
    "Novak",
    "Gallagher",
    "Kim",
    "Diaz",
    "Mercer",
    "Sato",
    "Brooks",
    "Castillo",
    "Fischer",
    "Nair",
    "Romero",
    "Walsh",
    "Park",
    "Sinclair",
    "Mendez",
    "Bauer",
    "Choudhury",
    "Sterling",
    "Delgado",
    "Keller",
    "Ibrahim",
]

STREETS = [
    "Maple Ave",
    "Cedar Ln",
    "Oakridge Blvd",
    "Harbor View Dr",
    "Beacon St",
    "Sycamore Rd",
    "Chestnut St",
    "Willow Creek Way",
    "Highland Ave",
    "Riverfront Pkwy",
]

CITIES = [
    ("Boston", "MA"),
    ("Seattle", "WA"),
    ("Austin", "TX"),
    ("Chicago", "IL"),
    ("Denver", "CO"),
    ("San Diego", "CA"),
    ("Portland", "OR"),
    ("Minneapolis", "MN"),
]

CONDITIONS_POOL = [
    "Essential Hypertension",
    "Type 2 Diabetes Mellitus",
    "Hyperlipidemia",
    "Mild Persistent Asthma",
    "Atrial Fibrillation",
    "Hypothyroidism",
    "Chronic Kidney Disease Stage 3",
    "Osteoarthritis",
    "Gastroesophageal Reflux Disease",
    "Coronary Artery Disease",
    "Migraine without Aura",
    "Iron Deficiency Anemia",
    "Generalized Anxiety Disorder",
    "Obstructive Sleep Apnea",
]

ALLERGIES_POOL = [
    "Penicillin",
    "Sulfa drugs",
    "Latex",
    "Peanuts",
    "Iodinated contrast",
    "Aspirin",
    "Shellfish",
    "Codeine",
    "Tree pollen",
]

CLINICIANS = [
    "Dr. Sarah Chen, MD",
    "Dr. James Okafor, MD",
    "Dr. Rachel Alvarez, DO",
    "Dr. Benjamin Park, MD",
    "Nora Lindqvist, NP-C",
]

NOTE_TEMPLATES: list[tuple[NoteCategory, str]] = [
    (
        NoteCategory.PROGRESS,
        "Patient presented for routine outpatient follow-up. Reports good adherence to current "
        "regimen with no acute cardiopulmonary symptoms. BP 124/78 mmHg, HR 72 bpm, SpO2 99% RA.",
    ),
    (
        NoteCategory.LAB,
        "Comprehensive metabolic panel and HbA1c reviewed. Electrolytes within normal limits; "
        "lipids improved since prior quarter. Continue current preventive therapy and recheck in 90 days.",
    ),
    (
        NoteCategory.MEDICATION,
        "Medication reconciliation completed. Verified allergy profile prior to refilling maintenance "
        "prescriptions. Counseled patient on side-effect monitoring and daily blood pressure log.",
    ),
    (
        NoteCategory.CONSULTATION,
        "Specialist consultation notes integrated into care plan. Recommended lifestyle modifications, "
        "structured exercise program, and repeat diagnostic imaging if symptoms persist.",
    ),
    (
        NoteCategory.DISCHARGE,
        "Post-observation discharge summary reviewed. Patient stabilized and cleared for outpatient "
        "continuity of care. Return precautions discussed and follow-up scheduled within 7 days.",
    ),
]

BLOOD_TYPES = [
    BloodType.O_POS,
    BloodType.A_POS,
    BloodType.B_POS,
    BloodType.AB_POS,
    BloodType.O_NEG,
    BloodType.A_NEG,
    BloodType.B_NEG,
    BloodType.AB_NEG,
]

STATUS_WEIGHTS = [
    (PatientStatus.ACTIVE, 0.56),
    (PatientStatus.FOLLOW_UP, 0.22),
    (PatientStatus.CRITICAL, 0.10),
    (PatientStatus.INACTIVE, 0.12),
]


def _pick_status(rng: random.Random) -> PatientStatus:
    roll = rng.random()
    cumulative = 0.0
    for st, weight in STATUS_WEIGHTS:
        cumulative += weight
        if roll <= cumulative:
            return st
    return PatientStatus.ACTIVE


async def seed_database_if_empty(db: AsyncSession, count: int = 120) -> int:
    """Populate realistic clinical sample data if the patients table is empty."""
    existing = await db.execute(select(func.count(Patient.id)))
    if int(existing.scalar_one()) > 0:
        return 0

    rng = random.Random(42)  # Deterministic seed for reproducible environments
    now = datetime.now(UTC)
    created_patients: list[Patient] = []

    for idx in range(1, count + 1):
        first = FIRST_NAMES[(idx - 1) % len(FIRST_NAMES)]
        last = LAST_NAMES[((idx - 1) * 7 + idx // len(FIRST_NAMES)) % len(LAST_NAMES)]
        age_years = rng.randint(19, 86)
        dob = date.today() - timedelta(days=age_years * 365 + rng.randint(0, 360))
        city, state = rng.choice(CITIES)
        street_num = rng.randint(100, 9899)
        street = rng.choice(STREETS)
        status = _pick_status(rng)
        blood_type = rng.choice(BLOOD_TYPES)

        num_conditions = rng.choices([0, 1, 2, 3], weights=[0.15, 0.4, 0.3, 0.15])[0]
        if status == PatientStatus.CRITICAL and num_conditions == 0:
            num_conditions = 2
        conditions = rng.sample(CONDITIONS_POOL, k=num_conditions)

        num_allergies = rng.choices([0, 1, 2], weights=[0.45, 0.4, 0.15])[0]
        allergies = rng.sample(ALLERGIES_POOL, k=num_allergies)

        days_ago = rng.randint(0, 14) if status == PatientStatus.CRITICAL else rng.randint(1, 180)
        last_visit = now - timedelta(days=days_ago, hours=rng.randint(0, 23))

        patient = Patient(
            mrn=f"MRN-{10000 + idx}",
            first_name=first,
            last_name=last,
            date_of_birth=dob,
            email=f"{first.lower()}.{last.lower()}{idx}@example-health.org",
            phone=f"({rng.randint(201, 989)}) {rng.randint(200, 999)}-{rng.randint(1000, 9999)}",
            address=f"{street_num} {street}, {city}, {state} {rng.randint(10001, 99500)}",
            blood_type=blood_type.value,
            status=status.value,
            allergies=allergies,
            conditions=conditions,
            last_visit=last_visit,
            version=1,
            created_at=last_visit - timedelta(days=rng.randint(30, 365)),
            updated_at=last_visit,
        )

        # Attach 1-4 realistic clinical notes per patient
        num_notes = rng.randint(2, 4) if idx <= 25 or status == PatientStatus.CRITICAL else rng.randint(1, 3)
        for n_idx in range(num_notes):
            category, template = rng.choice(NOTE_TEMPLATES)
            note_ts = last_visit - timedelta(days=n_idx * rng.randint(7, 35))
            if n_idx == 0 and category.value not in VISIT_CATEGORIES:
                # The newest note is the visit that set last_visit, so it must be a
                # visit-type note. Swap without another rng call so every later
                # patient and note seeds exactly as before.
                category, template = NOTE_TEMPLATES[0]
            condition_context = (
                f" Monitoring {conditions[0]}." if conditions else " Routine preventive wellness check."
            )
            patient.notes.append(
                PatientNote(
                    author=rng.choice(CLINICIANS),
                    category=category.value,
                    content=f"{template}{condition_context}",
                    note_timestamp=note_ts,
                    is_encounter=category.value in VISIT_CATEGORIES,
                    created_at=note_ts,
                )
            )

        created_patients.append(patient)

    db.add_all(created_patients)
    await db.commit()
    return len(created_patients)
