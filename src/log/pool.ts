/** A thread that does one job at a time. */
export interface Hand<Job> {
  run(job: Job): Promise<unknown>
  fire(): void
}

interface Waiting<Job> {
  job: Job
  resolve: (result: any) => void
  reject: (error: unknown) => void
}

/** Spreads jobs over several threads, which are started when they are needed. */
export class Pool<Job> {
  #idle: Hand<Job>[] = []
  #busy = new Set<Hand<Job>>()
  #queue: Waiting<Job>[] = []
  #hire: () => Hand<Job>
  #limit: number

  constructor(hire: () => Hand<Job>, limit: number) {
    this.#hire = hire
    this.#limit = Math.max(1, limit)
  }

  /** `next` puts the job at the front, for when someone is waiting for it. */
  run<Result>(job: Job, next = false): Promise<Result> {
    return new Promise((resolve, reject) => {
      const waiting = { job, resolve, reject }
      if (next) this.#queue.unshift(waiting)
      else this.#queue.push(waiting)
      this.#start()
    })
  }

  close() {
    for (const hand of [...this.#idle, ...this.#busy]) hand.fire()
    this.#idle = []
    this.#queue = []
  }

  #start() {
    while (this.#queue.length && this.#busy.size < this.#limit) {
      const hand = this.#idle.pop() ?? this.#hire()
      const { job, resolve, reject } = this.#queue.shift()!
      this.#busy.add(hand)
      hand
        .run(job)
        .then(
          (result) => {
            this.#idle.push(hand)
            resolve(result)
          },
          (error) => {
            // It may have run out of memory, so the next job gets a new one.
            hand.fire()
            reject(error)
          },
        )
        .finally(() => {
          this.#busy.delete(hand)
          this.#start()
          // Threads keep the memory of the largest log they have read. One is enough to wait for more.
          if (!this.#queue.length) for (const spare of this.#idle.splice(1)) spare.fire()
        })
    }
  }
}
