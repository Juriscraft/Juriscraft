// Production entrypoint. Feature modules remain independently testable while
// esbuild emits one browser-safe bundle for the static Vercel deployment.
import "./app-main.js";
import "./pcl-case-law.js";
