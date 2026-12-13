require('dotenv/config');

const nodemailer = require('nodemailer');

async function main() {
  const missing = ['SMTP_HOST', 'SMTP_USER', 'SMTP_PASS'].filter((key) => !process.env[key]);
  if (missing.length) {
    throw new Error(`Missing SMTP configuration: ${missing.join(', ')}`);
  }

  const port = Number(process.env.SMTP_PORT || 465);
  if (!Number.isInteger(port) || port < 1 || port > 65535) {
    throw new Error('SMTP_PORT must be a valid TCP port');
  }

  const transport = nodemailer.createTransport({
    host: process.env.SMTP_HOST,
    port,
    secure: port === 465,
    auth: { user: process.env.SMTP_USER, pass: process.env.SMTP_PASS },
    connectionTimeout: 5000,
    greetingTimeout: 5000,
    socketTimeout: 8000,
  });

  try {
    await transport.verify();
    await transport.sendMail({
      from: process.env.MAIL_FROM || process.env.SMTP_USER,
      to: process.env.SMTP_USER,
      subject: 'ÀJỌ SMTP connection test',
      text: 'SMTP is configured and can send mail for ÀJỌ.',
    });
    console.log(`SMTP verified and test email sent to ${process.env.SMTP_USER}.`);
  } finally {
    transport.close();
  }
}

main().catch((error) => {
  console.error('SMTP test failed:', error instanceof Error ? error.message : error);
  process.exitCode = 1;
});
