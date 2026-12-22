import mysql from "mysql2/promise";
import "dotenv/config";

const url = process.env.DATABASE_URL ?? "";
const m = url.match(/^mysql:\/\/([^:]+):([^@]+)@([^/]+)\/([^?]+)/);
if (!m) {
  console.error("DATABASE_URL format not recognized");
  process.exit(1);
}
const [, user, password, host, database] = m;
const conn = await mysql.createConnection({
  host,
  user,
  password,
  database,
  port: 4000,
  ssl: { minVersion: "TLSv1.2", rejectUnauthorized: true },
});

const [users] = await conn.execute("select id, name, username, phone from users order by id desc limit 5");
console.log("USERS:", JSON.stringify(users));

const [chats] = await conn.execute("select id, kind, title, owner_id from chats order by id desc limit 6");
console.log("CHATS:", JSON.stringify(chats));

const [members] = await conn.execute("select chat_id, user_id, role from chat_members order by chat_id desc limit 8");
console.log("MEMBERS:", JSON.stringify(members));

await conn.end();
