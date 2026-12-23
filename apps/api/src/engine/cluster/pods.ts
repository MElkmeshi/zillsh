import type {
  V1Container,
  V1Job,
  V1PodSpec,
  V1Volume,
} from '@kubernetes/client-node';
import type { ClusterConnection, Plain } from './cluster-client.js';

/** On everything Zillsh makes in the namespace. */
export const MANAGED = { 'app.kubernetes.io/managed-by': 'zillsh' };

/** A Job, or something else in the cluster, that failed: words for the user. */
export class CheckFailed extends Error {}
/** A pod whose image can't be pulled or run: the image's fault, whatever the pod was for. */
export class ImageProblem extends CheckFailed {}

const IMAGE_REASONS = [
  'ImagePullBackOff',
  'InvalidImageName',
  'ErrImageNeverPull',
  'ImageInspectError',
];
const TAIL = 500;

/**
 * A pod that meets the `restricted` standard, as every pod of an instance
 * does (decision 0017, point 8): the runtime image's user, no capability, a
 * read-only root, and no Kubernetes token. Each container gets a /tmp of its
 * own.
 */
export function restrictedPod(
  containers: Plain<V1Container>[],
  volumes: V1Volume[] = [],
): Plain<V1PodSpec> {
  return {
    automountServiceAccountToken: false,
    enableServiceLinks: false,
    securityContext: {
      runAsNonRoot: true,
      runAsUser: 1000,
      runAsGroup: 1000,
      fsGroup: 1000,
      seccompProfile: { type: 'RuntimeDefault' },
    },
    containers: containers.map((container) => ({
      ...container,
      securityContext: {
        allowPrivilegeEscalation: false,
        readOnlyRootFilesystem: true,
        capabilities: { drop: ['ALL'] },
      },
      volumeMounts: [
        { name: `tmp-${container.name}`, mountPath: '/tmp' },
        ...(container.volumeMounts ?? []),
      ],
    })),
    volumes: [
      ...containers.map(({ name }) => ({ name: `tmp-${name}`, emptyDir: {} })),
      ...volumes,
    ],
  };
}

export interface JobEnd {
  ok: boolean;
  /** The end of what it printed. */
  output: string;
  node: string | undefined;
}

export const sleep = (ms: number) =>
  new Promise<void>((resolve) => setTimeout(resolve, ms));

/**
 * Creates a Job of one pod and waits for its end. Throws a CheckFailed when
 * its pod can't start, or doesn't end within `timeoutMs`, with the reason
 * Kubernetes gives. `stop` ends the wait early, by throwing.
 */
export async function runJob(
  cluster: ClusterConnection,
  job: V1Job,
  { pollMs, timeoutMs }: { pollMs: number; timeoutMs: number },
  stop: () => Promise<void> = () => Promise.resolve(),
): Promise<JobEnd> {
  await cluster.create(job);
  const name = job.metadata!.name!;
  const started = Date.now();
  for (;;) {
    await sleep(pollMs);
    const [pod] = await cluster.pods(`job-name=${name}`);
    const container = pod?.status?.containerStatuses?.[0];
    if (pod?.status?.phase === 'Succeeded' || pod?.status?.phase === 'Failed') {
      const ended = container?.state?.terminated;
      const output = (await cluster.logs(pod.metadata!.name!)).trim();
      return {
        ok: pod.status.phase === 'Succeeded',
        output:
          output ||
          `its pod ended: ${ended?.message || ended?.reason || pod.status.message || pod.status.reason || 'no reason given'}`,
        node: pod.spec?.nodeName,
      };
    }
    const waiting = container?.state?.waiting;
    if (waiting?.reason && IMAGE_REASONS.includes(waiting.reason))
      throw new ImageProblem(
        `the image ${cluster.config.runtimeImage} can't be used: ${tail(waiting.message || waiting.reason)}`,
      );
    await stop();

    const waited = Date.now() - started;
    // Refused by a quota, a policy or the namespace's standard. It may still
    // pass for a moment in a new namespace, before its default account exists.
    if (!pod && waited > 15_000) {
      const refused = (await cluster.events('Job', name)).findLast(
        (event) => event.reason === 'FailedCreate',
      );
      if (refused)
        throw new CheckFailed(
          `Kubernetes refuses its pod: ${tail(refused.message ?? '')}`,
        );
    }
    if (waited > timeoutMs) {
      const unscheduled = pod?.status?.conditions?.find(
        (condition) =>
          condition.type === 'PodScheduled' && condition.status === 'False',
      );
      const why =
        waiting?.message ||
        waiting?.reason ||
        unscheduled?.message ||
        (pod &&
          (await cluster.events('Pod', pod.metadata!.name!)).at(-1)?.message);
      throw new CheckFailed(
        `its pod didn't end within ${Math.round(timeoutMs / 1000)} seconds${why ? `: ${tail(why)}` : ''}`,
      );
    }
  }
}

/** The last characters of a message, on one line. */
export function tail(text: string): string {
  const line = text.replace(/\s*\n\s*/g, ' ').trim();
  return line.length > TAIL ? `…${line.slice(-TAIL)}` : line;
}
