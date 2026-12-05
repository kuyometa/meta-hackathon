// Must be imported before @react-three/fiber. Its native build `require`s three, which
// resolves to three/build/three.cjs. Since r18x that file calls process.emitWarning
// (a Node API) to deprecate CommonJS. React Native's `process` has no emitWarning,
// so loading R3F threw "undefined is not a function" on the device (#58 device run).
// A no-op keeps the warning out of the app.

type ProcessWithWarning = { emitWarning?: (...args: unknown[]) => void };

const proc = (globalThis as { process?: ProcessWithWarning }).process;
if (proc && typeof proc.emitWarning !== 'function') {
  proc.emitWarning = () => {};
}

export {};
