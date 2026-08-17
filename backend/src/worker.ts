import { claimNextJob, processJob } from "./jobs/utils.js";
import { createHash } from "crypto";

async function sleep(ms: number) {
    return new Promise(resolve => setTimeout(resolve, ms));
}

async function main() {
    const workerId = "worker_" + createHash("sha256").update(Math.random().toString()).digest("hex").substring(0, 12);

    while(true) {
        const job = await claimNextJob(workerId)
        if(!job) {
            console.log("No job available, waiting for 5 seconds...");
            await sleep(5000);
            continue;
        }
        console.log(`Claimed job ${job.id} of type ${job.type} for processing by worker ${workerId}`);

        try{
            const res = await processJob(job.id, workerId);
            switch(res) {
                case "COMPLETED":
                    console.log(`Job ${job.id} completed successfully by worker ${workerId}`);
                    break;
                case "QUEUED":
                    console.log(`Job ${job.id} failed but re-queued for processing by worker ${workerId}`);
                    break;
                case "FAILED":
                    console.log(`Job ${job.id} failed and reached max attempts, marked as FAILED by worker ${workerId}`);
                    break;
                default:
                    console.log(`Job ${job.id} returned unexpected status: ${res}`);
            }
        }catch(error) {
            console.error(`Error processing job ${job.id}:`, error);
        }
    }
}

main();