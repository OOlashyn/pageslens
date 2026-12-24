/**
 * Something the user can fix, such as an argument, a file or the site: the command can't run, so
 * it prints `report()` and exits with code 2. Any other error is unexpected (see `run` in cli.ts).
 */
export class PageslensError extends Error {
  /** What the command line prints, ending in a newline. */
  report(): string {
    return `error: ${this.message}\n`;
  }
}
