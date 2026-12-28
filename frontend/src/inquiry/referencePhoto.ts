// A phone photo weighs several megabytes and carries the place it was taken.
// It is redrawn small in the buyer's browser first: it goes up quickly on a slow
// connection, and nothing but the picture leaves the phone.
import { validReferencePhoto } from "./requests-api";

const SIDE = 1600;

export async function prepareReferencePhoto(file: File): Promise<File> {
  if (!file.type.startsWith("image/")) throw new Error("photo_invalid");
  try {
    const image = await createImageBitmap(file);
    try {
      const scale = Math.min(1, SIDE / Math.max(image.width, image.height));
      const canvas = document.createElement("canvas");
      canvas.width = Math.max(1, Math.round(image.width * scale));
      canvas.height = Math.max(1, Math.round(image.height * scale));
      const draw = canvas.getContext("2d");
      if (!draw) throw new Error("no_canvas");
      draw.fillStyle = "#ffffff";
      draw.fillRect(0, 0, canvas.width, canvas.height);
      draw.imageSmoothingQuality = "high";
      draw.drawImage(image, 0, 0, canvas.width, canvas.height);
      const blob = await new Promise<Blob | null>((done) => canvas.toBlob(done, "image/jpeg", 0.85));
      if (!blob || blob.size === 0) throw new Error("no_blob");
      return new File([blob], "photo.jpg", { type: "image/jpeg" });
    } finally {
      image.close();
    }
  } catch {
    // An unusual picture this browser cannot redraw still goes as it is.
    if (validReferencePhoto(file)) return file;
    throw new Error("photo_invalid");
  }
}
