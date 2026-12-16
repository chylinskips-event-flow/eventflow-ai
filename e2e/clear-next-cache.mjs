// Czyści cache danych Next przed startem serwera testowego (patrz playwright.config.ts).
import { rmSync } from "node:fs";

rmSync(".next/cache/fetch-cache", { recursive: true, force: true });
