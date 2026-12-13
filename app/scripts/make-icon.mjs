import sharp from "sharp";
import { mkdirSync } from "node:fs";

mkdirSync("build", { recursive: true });
await sharp("public/favicon.svg", { density: 512 }).resize(512, 512).png().toFile("build/icon.png");
console.log("build/icon.png written");
