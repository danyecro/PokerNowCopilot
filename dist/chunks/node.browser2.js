import { A as AnthropicError } from "../serviceWorker.js";
import "./storage.js";
import "./constants.js";
import "./agentEngineClient.js";
import "./tournament.js";
function unavailable(module) {
  return new Proxy({}, {
    get(_target, property) {
      if (typeof property === "symbol")
        return void 0;
      throw new AnthropicError(`\`${module}.${property}\` is not available in this environment; it needs a Node.js-compatible runtime`);
    }
  });
}
const fs = /* @__PURE__ */ unavailable("fs");
const path = /* @__PURE__ */ unavailable("path");
export {
  fs,
  path
};
//# sourceMappingURL=node.browser2.js.map
