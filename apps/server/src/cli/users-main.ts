import { mkdir } from 'node:fs/promises';
import path from 'node:path';
import { createInterface } from 'node:readline/promises';
import { SessionStore, UserStore } from '../auth';
import { parseEnv } from '../env';
import { migrate, migrations, openDatabase } from '../storage';
import { runUsersCli } from './users';

/** Reads a line from the terminal without echoing it. Falls back to a plain line when stdin is piped. */
async function promptSecret(question: string): Promise<string> {
  if (!process.stdin.isTTY) {
    const rl = createInterface({ input: process.stdin });
    const iterator = rl[Symbol.asyncIterator]();
    const line = await iterator.next();
    rl.close();
    return line.done === true ? '' : line.value;
  }

  process.stdout.write(question);
  return new Promise((resolve) => {
    let input = '';
    process.stdin.setRawMode(true);
    process.stdin.resume();
    process.stdin.setEncoding('utf8');
    const onData = (chunk: string) => {
      for (const char of chunk) {
        if (char === '\r' || char === '\n') {
          process.stdin.setRawMode(false);
          process.stdin.pause();
          process.stdin.removeListener('data', onData);
          process.stdout.write('\n');
          resolve(input);
          return;
        }
        if (char === '\u0003') {
          process.stdin.setRawMode(false);
          process.stdout.write('\n');
          process.exit(130);
        }
        if (char === '\u007f' || char === '\b') input = input.slice(0, -1);
        else input += char;
      }
    };
    process.stdin.on('data', onData);
  });
}

async function main(): Promise<number> {
  const env = parseEnv(process.env);
  await mkdir(env.DATA_DIR, { recursive: true });
  const db = openDatabase(path.join(env.DATA_DIR, 'backnet.db'));
  try {
    migrate(db, migrations);
    const users = new UserStore(db);
    const sessions = new SessionStore(db, users);
    return await runUsersCli(process.argv.slice(2), {
      users,
      sessions,
      promptSecret,
      out: (line) => {
        console.log(line);
      },
    });
  } finally {
    db.close();
  }
}

main().then(
  (code) => {
    process.exit(code);
  },
  (error: unknown) => {
    console.error(error instanceof Error ? error.message : error);
    process.exit(1);
  },
);
