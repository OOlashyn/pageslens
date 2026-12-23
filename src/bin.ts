#!/usr/bin/env node
import { ExitCode, run } from './cli.js';
import { guardOutput } from './util/output.js';

let outputFailed = false;
guardOutput(process.stdout, (error) => {
  outputFailed = true;
  process.exitCode = ExitCode.Usage;
  process.stderr.write(`error: can't write the output: ${error.message}\n`);
});
// There's nowhere left to report a stderr that can't be written
guardOutput(process.stderr, () => {});

const exitCode = await run(process.argv.slice(2));
if (!outputFailed) process.exitCode = exitCode;
