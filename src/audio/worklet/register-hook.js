// First module of the stretch worklet. While the unmodified signalsmith-stretch module evaluates, it
// would register its own processor; this hook captures that class instead, so stretch-worklet.js can
// register OpenStand's subclass under the same name. It must be imported before the package.
export const hook = { Base: null };

const realRegisterProcessor = globalThis.registerProcessor;

globalThis.registerProcessor = function (name, processorCtor) {
  if (name === "signalsmith-stretch" && !hook.Base) {
    hook.Base = processorCtor;
    return;
  }
  return realRegisterProcessor.call(globalThis, name, processorCtor);
};

hook.restore = () => {
  globalThis.registerProcessor = realRegisterProcessor;
};
