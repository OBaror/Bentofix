import fs from "node:fs/promises";
import path from "node:path";
import process from "node:process";
import pg from "pg";

const { Client } = pg;

async function main() {
  const [, , connectionString, ...fileArgs] = process.argv;

  if (!connectionString || fileArgs.length === 0) {
    throw new Error("Usage: node scripts/apply-sql-files.mjs <connectionString> <sqlFile> [sqlFile...]");
  }

  const client = new Client({
    connectionString,
    ssl: {
      rejectUnauthorized: false,
    },
  });

  await client.connect();

  try {
    for (const fileArg of fileArgs) {
      const resolvedPath = path.resolve(process.cwd(), fileArg);
      const sql = await fs.readFile(resolvedPath, "utf8");
      console.log(`APPLYING ${fileArg}`);
      await client.query(sql);
      console.log(`APPLIED ${fileArg}`);
    }
  } finally {
    await client.end();
  }
}

main().catch((error) => {
  console.error("APPLY_SQL_FAILED", error.message);
  if (error.code) {
    console.error("PG_CODE", error.code);
  }
  if (error.position) {
    console.error("PG_POSITION", error.position);
  }
  process.exitCode = 1;
});