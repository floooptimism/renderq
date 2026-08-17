import Fastify from "fastify";
import multipart from '@fastify/multipart';
import "dotenv/config";
import { CreateJobSchema } from "./jobs/schemas.js";
import { enqueueJob } from "./jobs/utils.js";
import { CreateImageSessionSchema } from "./images/schemas.js";
import { createImageSession } from "./images/utils.js";

const fastify = Fastify({ logger: true }).register(multipart);

fastify.get("/", async (request, reply) => {
  return { hello: "world" };
});

fastify.post("/images", async (request, reply) => {
  const part = await request.file({
    limits: {
      files: 1,
      fileSize: 10 * 1024 * 1024,
    },
  });

  if (!part) {
    return reply.status(400).send({
      message: "Image file is required",
    });
  }

  const result = CreateImageSessionSchema.safeParse({
    filename: part.filename,
    contentType: part.mimetype,
  });

  if (!result.success) {
    part.file.resume(); // Discard the file stream to free resources
    return reply.status(400).send({
      message: "Invalid image session data",
      errors: result.error,
    });
  }

  try{
    const imageSession = await createImageSession(result.data, part);
  
    return reply.status(200).send({
      message: "Image session created successfully",
      data: imageSession,
    });

  } catch (error) {
    return reply.status(500).send({
      message: "Error creating image session",
      error,
    });
  }
});

fastify.post("/jobs", async (request, reply) => {
  if (!request.body) {
    reply.status(400);
    return { message: "Request body is required" };
  }

  const { type, payload, imageSessionId } = request.body as {
    type: string;
    payload: any;
    imageSessionId: number;
  };
  const result = CreateJobSchema.safeParse({ type, payload, imageSessionId });

  let responseData: unknown = result.data;

  if (result.success) {
    const job = await enqueueJob({
      type: result.data.type,
      payload: result.data.payload,
      maxAttempts: result.data.maxAttempts,
      imageSessionId: result.data.imageSessionId,
    });
    responseData = { ...result.data, jobId: job!.id } as unknown;
    reply.status(200);
  } else {
    reply.status(400);
  }

  return result.success
    ? { message: "Job created successfully", data: responseData }
    : { message: "Invalid job data", errors: result.error };
});

fastify.listen({ port: Number(process.env.PORT) || 3000 }, (err, address) => {
  if (err) {
    fastify.log.error(err);
    process.exit(1);
  }
  fastify.log.info(`Server listening at ${address}`);
});
