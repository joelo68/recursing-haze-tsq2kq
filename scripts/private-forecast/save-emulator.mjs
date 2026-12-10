// Emulator-only test helper. Never accepts a production project or a remote host.
import { isDeepStrictEqual } from 'node:util';
export async function saveEmulatorDocuments(db, documents, projectId) {
 if (!['demo-drcyj-private-forecast','demo-drcyj-ci'].includes(projectId) || !/^127\.0\.0\.1:\d+$/.test(process.env.FIRESTORE_EMULATOR_HOST || '')) throw Error('local demo emulator required');
 for (const data of documents) {
  if (!['cyj','anniu'].includes(data?.brandId) || !/^\d{4}$/.test(data?.year || '') || data?.schemaVersion !== 'private-forecast-backtest-v1') throw Error('invalid document');
  const ref=data.brandId==='cyj' ? db.doc(`artifacts/default-app-id/public/data/projection_private_backtest/${data.year}`) : db.doc(`brands/${data.brandId}/projection_private_backtest/${data.year}`);
  await db.runTransaction(async tx=>{const snap=await tx.get(ref);if(snap.exists){if(!isDeepStrictEqual(snap.data(),data))throw Error('existing data conflict');return;}tx.create(ref,data);});
 }
}
