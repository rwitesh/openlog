/**
 * An export reads media files and an import replaces them, so they must not run together. Media
 * cleanup also waits for both.
 */
let activeExports = 0;
let exportsDone: Promise<void> | null = null;
let resolveExportsDone: (() => void) | null = null;
let activeImportGatePromise: Promise<void> | null = null;
let resolveImportGate: (() => void) | null = null;
let gateGeneration = 0;

/** Exports may overlap, so the gate stays closed until the last one releases it. */
export function acquireExportGate(): void {
  if (resolveImportGate) throw new Error("An import is in progress.");
  gateGeneration += 1;
  activeExports += 1;
  exportsDone ??= new Promise<void>((resolve) => {
    resolveExportsDone = resolve;
  });
}

/** Waits for a running import, then takes the export gate. Nothing can start in between. */
export async function holdExportGate(): Promise<void> {
  while (activeImportGatePromise) await activeImportGatePromise;
  acquireExportGate();
}

export function releaseExportGate(): void {
  if (activeExports === 0) return;
  activeExports -= 1;
  if (activeExports > 0) return;
  resolveExportsDone?.();
  resolveExportsDone = null;
  exportsDone = null;
}

export function acquireImportGate(): void {
  if (resolveImportGate) throw new Error("An import is already in progress.");
  if (activeExports > 0) throw new Error("An export is in progress.");
  gateGeneration += 1;
  activeImportGatePromise = new Promise<void>((resolve) => {
    resolveImportGate = resolve;
  });
}

/** Waits for running exports, then takes the import gate. Throws while another import runs. */
export async function holdImportGate(): Promise<void> {
  while (exportsDone) await exportsDone;
  acquireImportGate();
}

export function releaseImportGate(): void {
  resolveImportGate?.();
  resolveImportGate = null;
  activeImportGatePromise = null;
}

export async function waitForImportGate(): Promise<void> {
  while (activeImportGatePromise) await activeImportGatePromise;
}

/** Changes whenever an export or import acquires its gate. */
export function backupGateGeneration(): number {
  return gateGeneration;
}

/**
 * Resolves once neither gate is held, with the generation at that moment. A caller whose
 * generation still matches later knows no export or import has started since.
 */
export async function waitForBackupGates(): Promise<number> {
  for (;;) {
    if (exportsDone) await exportsDone;
    else if (activeImportGatePromise) await activeImportGatePromise;
    else return gateGeneration;
  }
}
