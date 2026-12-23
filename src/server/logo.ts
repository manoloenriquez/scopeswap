/** Checks the bytes, not the label. SVG is left out because it can carry scripts. */
export function isImage(dataUrl: string): boolean {
  const match = /^data:image\/(png|jpeg|webp);base64,([A-Za-z0-9+/]+=*)$/.exec(dataUrl);
  if (!match) return false;
  const head = Buffer.from(match[2]!.slice(0, 24), "base64");
  if (match[1] === "png") return head.subarray(0, 8).toString("hex") === "89504e470d0a1a0a";
  if (match[1] === "jpeg") return head.subarray(0, 3).toString("hex") === "ffd8ff";
  return head.subarray(0, 4).toString("latin1") === "RIFF" && head.subarray(8, 12).toString("latin1") === "WEBP";
}
