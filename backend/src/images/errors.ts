export type ImageErrorStatusCode = 400 | 413 | 415

export class ImageError extends Error {
  constructor(message: string, readonly statusCode: ImageErrorStatusCode) {
    super(message)
    this.name = "ImageError"
  }
}
