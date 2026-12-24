import {
  readFileSync,
  writeFileSync,
  renameSync,
  existsSync,
  statSync,
} from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { parse } from "csv-parse/sync";
import nodemailer from "nodemailer";
import "dotenv/config";

const directory = path.dirname(fileURLToPath(import.meta.url));
const csvPath = path.resolve(directory, process.argv[2] ?? "recipients.csv");
const sentLogPath = path.join(directory, "sent-log.json");
const regularSubject =
  "Exploring Internship or Full-Time Opportunities in Business Roles";

function requiredEnv(name) {
  const value = process.env[name]?.trim();
  if (!value) {
    throw new Error(`Set ${name} in email_automation/.env before sending.`);
  }
  return value;
}

function getPositiveInteger(name, defaultValue) {
  const value = Number(process.env[name] ?? defaultValue);
  if (!Number.isSafeInteger(value) || value <= 0) {
    throw new Error(`${name} must be a positive whole number.`);
  }
  return value;
}

function normalizeHeader(header) {
  return header.trim().toLowerCase().replace(/[^a-z0-9]/g, "");
}

function isHiringTeamRecipient(recipient) {
  return recipient.firstName?.trim().toLowerCase() === "hiring team";
}

function getSubject(recipient) {
  if (!isHiringTeamRecipient(recipient)) {
    return regularSubject;
  }

  const company = recipient.company?.trim();
  return company
    ? `Exploring Opportunities at ${company}`
    : "Exploring Career Opportunities";
}

function readRecipients() {
  if (!existsSync(csvPath)) {
    throw new Error(
      `CSV not found: ${csvPath}\nCopy recipients.example.csv to recipients.csv and add your contacts.`,
    );
  }

  const records = parse(readFileSync(csvPath, "utf8"), {
    bom: true,
    columns: (headers) => {
      const seen = new Map();
      return headers.map((header) => {
        const normalized = normalizeHeader(header);
        if (!normalized) {
          throw new Error("The CSV must not contain blank column names.");
        }

        const count = (seen.get(normalized) ?? 0) + 1;
        seen.set(normalized, count);
        return count === 1 ? normalized : `${normalized}__${count}`;
      });
    },
    skip_empty_lines: true,
    trim: true,
  });

  if (records.length === 0) {
    throw new Error("The CSV has no recipient rows.");
  }

  const headers = Object.keys(records[0]).map((header) =>
    header.replace(/__\d+$/, ""),
  );
  if (!headers.includes("email")) {
    throw new Error('The CSV must include an "email" column.');
  }

  const seen = new Set();
  const recipients = records.map((record, index) => {
    const recipient = {};
    for (const [header, value] of Object.entries(record)) {
      const normalizedHeader = header.replace(/__\d+$/, "");
      if (normalizedHeader === "firstname") {
        recipient.firstName ??= value;
      } else if (normalizedHeader === "lastname") {
        recipient.lastName ??= value;
      } else if (normalizedHeader === "title") {
        recipient.title ??= value;
      } else if (normalizedHeader === "companyname" || normalizedHeader === "company") {
        recipient.company ??= value;
      } else if (normalizedHeader === "name") {
        recipient.name ??= value;
      } else if (normalizedHeader === "email") {
        recipient.email ??= value;
      }
    }

    const email = recipient.email?.trim();
    if (!email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      throw new Error(`Invalid or missing email on CSV row ${index + 2}.`);
    }

    const normalizedEmail = email.toLowerCase();
    if (seen.has(normalizedEmail)) {
      throw new Error(`Duplicate email "${email}" on CSV row ${index + 2}.`);
    }
    seen.add(normalizedEmail);
    recipient.email = email;
    return recipient;
  });

  return recipients;
}

function readSentLog() {
  if (!existsSync(sentLogPath)) {
    return {};
  }

  const log = JSON.parse(readFileSync(sentLogPath, "utf8"));
  if (!log || typeof log !== "object" || Array.isArray(log)) {
    throw new Error("sent-log.json must contain a JSON object.");
  }
  return log;
}

function getResumeAttachment() {
  const configuredPath = process.env.RESUME_PATH?.trim();
  if (!configuredPath) {
    throw new Error("Set RESUME_PATH in email_automation/.env to attach your resume.");
  }

  const resumePath = path.resolve(directory, configuredPath);
  if (!existsSync(resumePath) || !statSync(resumePath).isFile()) {
    throw new Error(`Resume file not found: ${resumePath}`);
  }

  return {
    filename: path.basename(resumePath),
    path: resumePath,
  };
}

function saveSentLog(log) {
  const temporaryPath = `${sentLogPath}.tmp`;
  writeFileSync(temporaryPath, `${JSON.stringify(log, null, 2)}\n`, "utf8");
  renameSync(temporaryPath, sentLogPath);
}

function createMessage(recipient, senderName) {
  if (isHiringTeamRecipient(recipient)) {
    const company = recipient.company?.trim();
    const companyLine = company ? ` at ${company}` : "";

    return [
      "Dear Hiring Team,",
      "",
      `I hope you're well. I'm reaching out to inquire about current or upcoming opportunities${companyLine}. I'm particularly interested in business development, product development, or related business roles.`,
      "",
      "I've attached my resume for your consideration. I'd welcome the opportunity to discuss how I might contribute to your team. Thank you for your time.",
      "",
      "Regards,",
      senderName,
    ].join("\n");
  }

  const fullName = [recipient.firstName, recipient.lastName]
    .filter(Boolean)
    .join(" ")
    .trim();
  const greeting = fullName || recipient.name?.trim() || "HR Team";
  const company = recipient.company?.trim();
  const companyLine = company ? ` at ${company}` : "";

  return [
    `Hello ${greeting},`,
    "",
    `I hope you're well. I'm reaching out to ask about a six-month internship starting in January 2027${companyLine}, particularly in business development, product development, or related business roles. I would also be interested in exploring a potential full-time opportunity after the internship.`,
    "",
    "I've attached my resume for your consideration. I'd welcome the opportunity to discuss how I might contribute to your team. Thank you for your time.",
    "",
    "Regards,",
    senderName,
  ].join("\n");
}

async function main() {
  const recipients = readRecipients();
  const sendEnabled = process.env.SEND_EMAILS?.trim().toLowerCase() === "true";
  const sentLog = readSentLog();
  const pending = recipients.filter(
    ({ email }) => !sentLog[email.toLowerCase()],
  );
  const maxEmails = getPositiveInteger("MAX_EMAILS_PER_RUN", 25);
  const batch = pending.slice(0, maxEmails);

  if (batch.length === 0) {
    console.log("No new recipients to process.");
    return;
  }

  if (!sendEnabled) {
    console.log("Dry run only. No emails were sent.");
    console.log(`Would send ${batch.length} email(s):`);
    for (const recipient of batch) {
      console.log(`  ${recipient.email} | ${getSubject(recipient)}`);
    }
    if (pending.length > batch.length) {
      console.log(
        `${pending.length - batch.length} recipient(s) exceed MAX_EMAILS_PER_RUN and were not included.`,
      );
    }
    console.log("Review the CSV and set SEND_EMAILS=true in .env to send.");
    return;
  }

  const address = requiredEnv("GMAIL_ADDRESS");
  const appPassword = requiredEnv("GMAIL_APP_PASSWORD");
  const senderName = requiredEnv("SENDER_NAME");
  const resumeAttachment = getResumeAttachment();
  const delayMs = getPositiveInteger("DELAY_BETWEEN_EMAILS_MS", 1000);
  const transporter = nodemailer.createTransport({
    host: "smtp.gmail.com",
    port: 465,
    secure: true,
    auth: { user: address, pass: appPassword },
  });

  await transporter.verify();
  console.log(`Sending ${batch.length} email(s) from ${address}.`);

  for (let index = 0; index < batch.length; index += 1) {
    const recipient = batch[index];
    const result = await transporter.sendMail({
      from: { name: senderName, address },
      to: recipient.email,
      subject: getSubject(recipient),
      text: createMessage(recipient, senderName),
      attachments: [resumeAttachment],
    });

    if (!result.accepted.some(
      (accepted) => accepted.toLowerCase() === recipient.email.toLowerCase(),
    )) {
      throw new Error(`Gmail did not accept ${recipient.email}.`);
    }

    sentLog[recipient.email.toLowerCase()] = new Date().toISOString();
    saveSentLog(sentLog);
    console.log(`Sent to ${recipient.email}.`);

    if (index < batch.length - 1) {
      await new Promise((resolve) => setTimeout(resolve, delayMs));
    }
  }

  console.log("Finished sending this batch.");
}

main().catch((error) => {
  console.error(`Email automation failed: ${error.message}`);
  process.exitCode = 1;
});
