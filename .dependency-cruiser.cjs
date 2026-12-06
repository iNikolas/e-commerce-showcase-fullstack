/** @type {import('dependency-cruiser').IConfiguration} */
module.exports = {
  forbidden: [
    {
      name: "no-circular",
      severity: "error",
      comment:
        "Circular dependencies are forbidden. Extract shared code or types into a leaf module or invert the dependency.",
      from: {},
      to: {
        circular: true,
      },
    },
    {
      name: "shared-must-stay-isolated",
      severity: "error",
      comment: "packages/shared cannot import from server, client, or e2e.",
      from: { path: "^packages/shared" },
      to: { path: "^packages/(server|client|e2e)" },
    },
    {
      name: "no-client-to-server-imports",
      severity: "error",
      comment:
        "packages/client must talk to packages/server over HTTP and share types via packages/shared.",
      from: { path: "^packages/client" },
      to: { path: "^packages/server" },
    },
    {
      name: "no-server-to-client-imports",
      severity: "error",
      comment: "packages/server cannot import from packages/client.",
      from: { path: "^packages/server" },
      to: { path: "^packages/client" },
    },
  ],
  options: {
    doNotFollow: {
      path: "node_modules",
    },
    exclude: {
      path: [
        "(^|/)node_modules(/|$)",
        "(^|/)dist(/|$)",
        "(^|/)\\.next(/|$)",
        "^packages/e2e/(playwright-report|test-results)(/|$)",
        "\\.d\\.[cm]?ts$",
      ],
    },
    tsPreCompilationDeps: "specify",
    combinedDependencies: true,
    enhancedResolveOptions: {
      exportsFields: ["exports"],
      conditionNames: ["import", "require", "node", "default", "types"],
      mainFields: ["module", "main", "types", "typings"],
    },
    reporterOptions: {
      text: {
        highlightFocused: true,
      },
    },
  },
};
