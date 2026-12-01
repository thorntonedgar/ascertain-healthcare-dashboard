import { expect, test } from '@playwright/test';

test.describe('Ascertain Health — Full-Stack Clinical E2E Journeys', () => {
  test('dashboard loads 120 seeded patients, charts, and theme toggle', async ({ page }) => {
    await page.goto('/');

    await expect(page.getByRole('heading', { name: 'Clinical Overview' })).toBeVisible();
    await expect(page.getByText(/^12\d$/).first()).toBeVisible();
    await expect(page.getByText('Patient Status Distribution')).toBeVisible();
    await expect(page.getByText('Priority Clinical Attention Queue')).toBeVisible();

    // Toggle dark theme and verify class
    await page.getByRole('button', { name: /switch to dark theme/i }).click();
    await expect(page.locator('html')).toHaveClass(/dark/);
    await page.getByRole('button', { name: /switch to light theme/i }).click();
  });

  test('patient roster handles 100+ virtualized records, search, filter, and pagination', async ({
    page,
  }) => {
    await page.goto('/patients');

    await expect(page.getByRole('heading', { name: 'Patient Roster' })).toBeVisible();
    await expect(page.getByTestId('virtualized-patient-list')).toBeVisible();
    // Virtual mode loads 100 rows first, then the next page when you scroll near the end.
    await expect(page.getByText(/Showing 100 of 12\d patients/i)).toBeVisible();
    await page.getByTestId('virtualized-patient-list').evaluate((el) => {
      el.scrollTop = el.scrollHeight;
    });
    await expect(page.getByText(/Showing 12\d of 12\d patients/i)).toBeVisible();

    // Non-blocking search
    const search = page.getByLabel('Filter patient roster');
    await search.fill('MRN-10001');
    await expect(page.getByText('MRN-10001')).toBeVisible();

    await page.getByRole('button', { name: 'Reset filters' }).click();
    await page.getByRole('button', { name: 'Paginated' }).click();
    await expect(page.getByText(/Page 1 of [67]/i)).toBeVisible();
  });

  test('full patient CRUD, clinical notes, SOAP assist, and AI summary journey', async ({
    page,
  }) => {
    const uniqueSuffix = Date.now().toString().slice(-5);
    const firstName = 'E2EPatient';
    const lastName = `Test${uniqueSuffix}`;

    // 1. Navigate to create form and verify client-side validation
    await page.goto('/patients/new');
    await page.getByRole('button', { name: 'Register Patient' }).click();
    await expect(page.getByText('First name is required')).toBeVisible();

    // 2. Fill valid patient form
    await page.getByLabel('First Name *').fill(firstName);
    await page.getByLabel('Last Name *').fill(lastName);
    await page.getByLabel('Date of Birth *').fill('1988-03-22');
    await page.getByLabel('Email Address *').fill(`e2e.${uniqueSuffix}@example.org`);
    await page.getByLabel('Phone Number *').fill('(617) 555-0199');
    await page.getByLabel('Residential Address *').fill('100 Clinical Way, Boston, MA 02115');
    await page.getByLabel('Blood Type').click();
    await page.getByRole('option', { name: 'A+', exact: true }).click();
    await page.getByLabel('Care Status').click();
    await page.getByRole('option', { name: 'Follow-up', exact: true }).click();
    await page.getByLabel('Active Conditions').fill('Essential Hypertension');
    await page.getByLabel('Active Conditions').press('Enter');
    await page.getByLabel('Allergies').fill('Penicillin');
    await page.getByLabel('Allergies').press('Enter');

    await page.getByRole('button', { name: 'Register Patient' }).click();

    // 3. Verify detail page + synthesized clinical summary
    await expect(page.getByRole('heading', { name: `${firstName} ${lastName}` })).toBeVisible();
    await expect(page.getByTestId('summary-narrative')).toContainText(`${firstName} ${lastName}`);
    await expect(page.getByTestId('summary-narrative')).toContainText('A+');

    // 4. Add a SOAP-assisted clinical note
    const noteBox = page.getByLabel('Clinical Observation');
    await noteBox.fill('Patient reports improved morning blood pressure readings.');
    await page.getByRole('button', { name: 'Structure as SOAP' }).click();
    await expect(noteBox).toHaveValue(/Subjective|\*\*S:\*\*|S \(Subjective\)/i, {
      timeout: 15_000,
    });
    await page.getByRole('button', { name: 'Add Note' }).click();

    await expect(page.getByText(/improved morning blood pressure readings/i).first()).toBeVisible();

    // 5. Delete the note
    await page.getByRole('button', { name: /^Delete .* note from / }).first().click();
    await page.getByRole('button', { name: 'Delete note', exact: true }).click();
    await expect(page.getByText(/No clinical notes found/i)).toBeVisible();

    // 6. Edit patient status
    await page.getByRole('link', { name: 'Edit Patient' }).click();
    await page.getByLabel('Care Status').click();
    await page.getByRole('option', { name: 'Active', exact: true }).click();
    await page.getByRole('button', { name: 'Save Changes' }).click();
    await expect(page.getByRole('heading', { name: `${firstName} ${lastName}` })).toBeVisible();

    // 7. Delete patient cleanly
    await page.getByRole('button', { name: 'Delete' }).click();
    await page.getByRole('button', { name: 'Yes, Delete' }).click();
    await expect(page.getByRole('heading', { name: 'Patient Roster' })).toBeVisible();
  });

  test('renders 404 page on unknown route', async ({ page }) => {
    await page.goto('/nonexistent-clinical-route');
    await expect(page.getByRole('heading', { name: 'Page not found' })).toBeVisible();
  });

  test('dispatches live Gemini Prior Auth agent job through Redis worker and inspects architecture diagram', async ({
    page,
  }) => {
    // 1. Architecture page shows live Postgres, Redis, and Gemini telemetry
    await page.goto('/architecture');
    await expect(
      page.getByRole('heading', { name: 'System Design & Live Architecture' }),
    ).toBeVisible();
    await expect(page.getByRole('img', { name: /System Architecture Diagram/i })).toBeVisible();
    await expect(page.getByText('connected').first()).toBeVisible();

    // Click Redis node on interactive SVG diagram
    await page.getByText('Redis 8 Cache & Queue').first().click();
    await expect(page.getByText('Caching & Messaging Tier')).toBeVisible();
    await expect(page.getByText('Agent Rule Regression Cases')).toBeVisible();

    // 2. Parse a sample referral fax and dispatch an AI Prior Auth job through Redis -> Worker -> Gemini
    await page.goto('/agents');
    await expect(
      page.getByRole('heading', { name: 'AI Clinical Operations Queue' }),
    ).toBeVisible();

    await page.getByRole('button', { name: 'Load Sample Referral Fax' }).click();
    await page.getByRole('button', { name: 'Parse Document & Pre-Fill' }).click();
    await expect(page.getByLabel('Payer / Plan')).toHaveValue(/BlueCross/i, { timeout: 15_000 });

    await page.getByRole('button', { name: 'Enqueue Agent Job' }).click();

    // Wait for worker to pick up from Redis and finish (completed or escalated)
    await expect(page.getByText(/Generated Submission Packet/i).first()).toBeVisible({
      timeout: 20_000,
    });

    // Open X12 278 EDI payload viewer
    await page.getByRole('button', { name: 'View X12 EDI' }).first().click();
    await expect(page.getByText(/ISA\*00\*/)).toBeVisible();
  });
});
