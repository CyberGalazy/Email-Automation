# Email automation

This folder contains a Gmail sender for personalized internship and full-time
opportunity outreach. Add your contacts to `recipients.csv` using
`recipients.example.csv` as a template. It accepts the columns shown in your
spreadsheet: `First Name`, `Last Name`, `Title`, `Company Name`, and `Email`.
Only `Email` is required. Duplicate company columns are accepted; the first
company value is used. It also accepts the earlier `name` and `company` column
names.

For a shared inbox, put `Hiring Team` in `First Name` and leave `Last Name` and
`Title` blank. These rows use a separate opportunity-focused email beginning
`Dear Hiring Team,`; the subject and message include the company name when
provided. Other rows keep the personalized internship/full-time email.

## Setup

1. Install Node.js.
2. In this folder, run `npm install`.
3. Copy `.env.example` to `.env` and fill in your Gmail address, a Gmail
   [App Password](https://support.google.com/accounts/answer/185833), and your
   sender name. Put your resume in this folder and set `RESUME_PATH` in `.env`
   to its filename, such as `resume.pdf`. App Passwords require 2-Step
   Verification.
4. Copy `recipients.example.csv` to `recipients.csv` and add the intended
   recipients. Keep `.env`, `recipients.csv`, and `sent-log.json` private; they
   are excluded by this folder's `.gitignore`.
5. Run `npm run send` to preview the addresses that would be contacted.
6. After reviewing the CSV and preview, set `SEND_EMAILS=true` in `.env` and run
   `npm run send` again to send.

The sender validates the CSV before sending, skips addresses already recorded
in `sent-log.json`, sends one message at a time, and limits each run using
`MAX_EMAILS_PER_RUN`. The sent log is local to this folder; keep it safe and
back it up if you need duplicate protection across machines. To process a
different CSV, pass its path, for example `npm run send -- other.csv`.

The message asks about a six-month internship or a full-time role in business
development, product development, or related business roles. Edit
`createMessage` and `subject` in `send-emails.js` to personalize the wording.
When sending is enabled, the configured resume file is attached to each email.
