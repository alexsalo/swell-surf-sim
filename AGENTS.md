# SWELL 3D Surf Simulator — Agent Instructions

## Workflow & Deployment Rules
- **Default branch for edits:** Always work on the **`staging`** branch (`git checkout staging`). Never push untested edits directly to `main` (Production) unless the user explicitly asks to promote to production.
- **Verification before pushing:** Always run `npm run build` (`tsc -b && vite build`) and ensure zero TypeScript or Vite errors before committing.
- **Auto-deploy on push:**
  - Pushing to `staging` deploys to Firebase Hosting Staging: **https://swell-surf-sim--staging-rkv1ib5j.web.app**
  - Pushing/merging to `main` deploys to Production: **https://swell-surf-sim.web.app**
- **After pushing:** Always reply with a short summary of changes, the commit SHA, and the live preview URL.

## Project Notes
- Stack: Vite 6, TypeScript, Three.js (WebGL2 custom GLSL shaders), procedural Web Audio API, lightweight React + Tailwind HUD (`src/ui/`).
- Core wave physics & rendering live in `src/engine/` (`waveMath.ts`, `oceanSystem.ts`, `surferPhysics.ts`, `surferModel.ts`, `cameraRig.ts`, `particles.ts`, `environment.ts`, `audio.ts`).
