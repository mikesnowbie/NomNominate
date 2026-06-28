/**
 * NomNominate Cloud Functions — Phase 0 stub.
 *
 * Phase 1 will add:
 *   - narrowBallot: de-dupe nominations, cap to ballotCap, handle confirm-pending flow.
 *   - tabulateResults: run AHP aggregation via @nomnominate/ahp, write result.
 *   - Phase-transition guards: validate state machine advances.
 *
 * Region: us-east1 — matches the Firestore database region chosen at project setup.
 */
import { initializeApp } from 'firebase-admin/app';
import { onRequest } from 'firebase-functions/v2/https';

initializeApp();

/** Health-check endpoint — confirms the Functions runtime is wired up. */
export const healthCheck = onRequest({ region: 'us-east1' }, (_req, res) => {
  res.json({ status: 'ok', service: 'NomNominate', phase: 0 });
});
