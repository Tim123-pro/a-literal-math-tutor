(function () {
  "use strict";
  // ---------- provider / platform abstraction layer (Job 19) ----------
  // One general interface for all providers (Claude artifact, Gemini Route B web app, Gemini Canvas).
  // No Node or server assumptions live here: each adapter in src/platform/<provider>.js supplies `createPlatform(cfg)`.
  // Contract:
  //   Platform = {
  //     name: "claude" | "gemini-api" | "gemini-canvas",
  //     brand: "Claude" | "Gemini",
  //     models: [{ id, name, note, tier, role? }],
  //     defaultModel: string,
  //     lightModel: { model, modelTier },
  //     fastModels: { solve, repair, intake },
  //     isBigModel(id): boolean,
  //     answeredBy(modelInfo, res): string,
  //     init(): Promise<{ sample, db, user, search, download, limits }>,
  //     sample: Function | null,    // (input, opts) => Promise<{ text, usage, modelApplied, model }>
  //     db: Object | null,
  //     user: Object | null,
  //     search: Object | null,      // { status(), call(objective, queries, signal, modelId) }
  //     download: Object | null,    // { save({ filename, data }) }
  //     limits: Function            // () => Promise<{ maxPromptBytes, images, tools, modelTiers }>
  //   }
  const PLATFORM_MODELS_CONFIG = {{provider-models}};
  {{provider-adapter}}
  const Platform = createPlatform(PLATFORM_MODELS_CONFIG);
