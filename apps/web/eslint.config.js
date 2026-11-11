import base from "@ordorago/config/eslint";

export default [
  ...base,
  { ignores: ["next-env.d.ts", ".next/**"] },
  {
    // The push service worker runs in a service worker scope, not in Node (Task 15)
    files: ["public/sw.js"],
    languageOptions: { globals: { self: "readonly", caches: "readonly" } },
  },
];
