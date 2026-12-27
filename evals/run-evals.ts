import { runEvaluation } from './evaluation-runner.js';

async function main(): Promise<void> {
  const { report } = await runEvaluation();
  if (report.status !== 'complete' || report.passedCount !== report.requestedIntents) {
    process.exitCode = 1;
  }
}

main().catch((error: unknown) => {
  console.error('Evaluation stopped:', error instanceof Error ? error.message : 'unknown error');
  process.exitCode = 1;
});
