// Sprawdza, czy identyfikatory Server Actions da się odczytać z działającej aplikacji
// (tak jak robi to tryb staging). Na celu local porównuje odczyt z manifestem lokalnego
// buildu — to test samego mechanizmu odczytu. Tylko GET-y, nic nie zapisuje.
// Użycie: node loadtest/check-actions.mjs [--target staging]
import { ACTION_NAMES, TARGET, describeTarget, discoverActionId, loadState, localManifestActionId, preflight } from "./lib.mjs";

console.log(`[cel] ${describeTarget()}`);
const st = loadState();
await preflight(st);
let failed = 0;
for (const name of ACTION_NAMES) {
  try {
    const found = await discoverActionId(name, st);
    if (TARGET === "local") {
      const expected = localManifestActionId(name);
      const ok = found === expected;
      if (!ok) failed++;
      console.log(`${ok ? "OK  " : "ŹLE "} ${name} ${found}${ok ? "" : ` (manifest: ${expected})`}`);
    } else {
      console.log(`OK   ${name} ${found}`);
    }
  } catch (e) {
    failed++;
    console.log(`BRAK ${name}: ${e.message}`);
  }
}
if (failed) {
  console.error(`[check-actions] ${failed} z ${ACTION_NAMES.length} akcji bez poprawnego identyfikatora.`);
  process.exit(1);
}
console.log(`[check-actions] OK: ${ACTION_NAMES.length} akcji.`);
