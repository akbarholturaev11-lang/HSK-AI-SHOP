// S06.05a: draws the public square from the original photo in the owner's
// browser. The whole item stays visible on a white background; nothing is cut
// or repainted. The encoder is one small module because Safari cannot write
// WebP from a canvas; it loads only when a picture is prepared.
const SIDE = 1080;

export async function squareWebp(photo: Blob): Promise<Blob> {
  const image = await createImageBitmap(photo);
  try {
    const canvas = document.createElement("canvas");
    canvas.width = canvas.height = SIDE;
    const draw = canvas.getContext("2d");
    if (!draw) throw new Error("no_canvas");
    draw.fillStyle = "#ffffff";
    draw.fillRect(0, 0, SIDE, SIDE);
    draw.imageSmoothingQuality = "high";
    const scale = SIDE / Math.max(image.width, image.height);
    const width = Math.round(image.width * scale), height = Math.round(image.height * scale);
    draw.drawImage(image, Math.round((SIDE - width) / 2), Math.round((SIDE - height) / 2), width, height);
    const { default: encode } = await import("@jsquash/webp/encode");
    return new Blob([await encode(draw.getImageData(0, 0, SIDE, SIDE), { quality: 82 })], { type: "image/webp" });
  } finally {
    image.close();
  }
}
