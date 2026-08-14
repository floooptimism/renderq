import Fastify from "fastify";
import "dotenv/config";
import { CreateJobSchema } from "./jobs/schemas.js";
import { enqueueJob } from "./jobs/utils.js";

const fastify = Fastify({ logger: true });

fastify.get("/", async (request, reply) => {
  return { hello: "world" };
});

fastify.post("/jobs", async (request, reply) => {
  if (!request.body) {
    reply.status(400);
    return { message: "Request body is required" };
  }

  const { type, payload } = request.body as { type: string; payload: any };
  const result = CreateJobSchema.safeParse({ type, payload });

  let responseData: unknown = result.data;

  if (result.success) {
    const job = await enqueueJob({
      type: result.data.type,
      payload: result.data.payload,
      maxAttempts: result.data.maxAttempts
    });
    responseData = { ...result.data, jobId: job!.id } as unknown;
  }

  result.success ? reply.status(200) : reply.status(400);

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
