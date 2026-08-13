import { JobType, type CreateJobInput, type JobPayload } from "./types.js";

function createJob<T extends JobType>(input: CreateJobInput<T>){
    return input; 
}

export function createFetchUrlJob(payload: JobPayload<typeof JobType.FETCH_URL>) {
    return createJob({
        type: JobType.FETCH_URL,
        maxAttempts: 3,
        payload
        }
    )
}

export function createImageProcessingJob(payload: JobPayload<typeof JobType.PROCESS_IMAGE>) {
    return createJob({
        type: JobType.PROCESS_IMAGE,
        maxAttempts: 2,
        payload
    })
}

export function createGenerateCsvJob(payload: JobPayload<typeof JobType.GENERATE_CSV>){
    return createJob({
        type: JobType.GENERATE_CSV,
        maxAttempts: 5,
        payload
    })
}