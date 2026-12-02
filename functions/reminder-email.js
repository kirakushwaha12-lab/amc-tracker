const nodemailer = require("nodemailer");
const crypto = require("node:crypto");

const SMTP_HOST = process.env.SMTP_HOST || "smtp.gmail.com";
const SMTP_PORT = Number(process.env.SMTP_PORT || 465);
const SMTP_SECURE =
    String(process.env.SMTP_SECURE || "true").toLowerCase() === "true";

const SMTP_USER = process.env.SMTP_USER || "info@aminint.com";
const EMAIL_FROM = process.env.EMAIL_FROM || "info@aminint.com";

const APP_URL = process.env.APP_URL;

if (!APP_URL) {
    throw new Error("APP_URL GitHub Secret is not configured.");
}

// -------------------- EMAIL CONTENT --------------------

function getReminderLabel(record) {
    if (record.daysLeft < 0) {
        return `OVERDUE by ${Math.abs(record.daysLeft)} day(s)`;
    }

    if (record.daysLeft === 0) {
        return "EXPIRES / DUE TODAY";
    }

    return `Due in ${record.daysLeft} day(s)`;
}

function buildEmailHtml(records, today, isTest, displayDate, escapeHtml) {
    const rows = records
        .map((record) => {
            const isOverdue = record.daysLeft < 0;
            const isDueToday = record.daysLeft === 0;

            const reminderColor = isOverdue
                ? "#b91c1c"
                : isDueToday
                    ? "#c2410c"
                    : "#1d4ed8";

            return `
                <tr>
                    <td style="padding:12px 10px;border-bottom:1px solid #e5e7eb;font-size:13px;">
                        ${escapeHtml(record.module)}
                    </td>
                    <td style="padding:12px 10px;border-bottom:1px solid #e5e7eb;font-size:13px;font-weight:600;">
                        ${escapeHtml(record.title)}
                    </td>
                    <td style="padding:12px 10px;border-bottom:1px solid #e5e7eb;font-size:13px;">
                        ${escapeHtml(record.company)}
                    </td>
                    <td style="padding:12px 10px;border-bottom:1px solid #e5e7eb;font-size:13px;white-space:nowrap;">
                        ${escapeHtml(displayDate(record.expiryDate))}
                    </td>
                    <td style="padding:12px 10px;border-bottom:1px solid #e5e7eb;font-size:13px;font-weight:600;color:${reminderColor};">
                        ${escapeHtml(getReminderLabel(record))}
                    </td>
                </tr>
            `;
        })
        .join("");

    const testNotice = isTest
        ? `
            <div style="margin:0 0 20px;padding:12px 16px;background:#fff7ed;border:1px solid #fed7aa;border-radius:6px;color:#9a3412;font-size:13px;">
                <strong>TEST EMAIL</strong> — This message was sent for testing purposes.
                Actual recipient routing is not being tested.
            </div>
        `
        : "";

    const recordsSection = records.length
        ? `
            <p style="margin:0 0 16px;font-size:14px;line-height:1.6;color:#374151;">
                The following company records require your attention:
            </p>

            <div style="width:100%;overflow-x:auto;margin-bottom:24px;">
                <table cellpadding="0" cellspacing="0" border="0"
                    style="width:100%;border-collapse:collapse;border:1px solid #e5e7eb;">
                    <thead>
                        <tr style="background:#f3f4f6;">
                            <th align="left" style="padding:12px 10px;font-size:12px;color:#374151;border-bottom:1px solid #d1d5db;">Module</th>
                            <th align="left" style="padding:12px 10px;font-size:12px;color:#374151;border-bottom:1px solid #d1d5db;">Record</th>
                            <th align="left" style="padding:12px 10px;font-size:12px;color:#374151;border-bottom:1px solid #d1d5db;">Company / Vendor / Unit</th>
                            <th align="left" style="padding:12px 10px;font-size:12px;color:#374151;border-bottom:1px solid #d1d5db;">Expiry / Due Date</th>
                            <th align="left" style="padding:12px 10px;font-size:12px;color:#374151;border-bottom:1px solid #d1d5db;">Reminder</th>
                        </tr>
                    </thead>
                    <tbody>
                        ${rows}
                    </tbody>
                </table>
            </div>
        `
        : `
            <div style="padding:18px;background:#f9fafb;border:1px solid #e5e7eb;border-radius:6px;margin-bottom:24px;">
                <p style="margin:0;font-size:14px;line-height:1.6;color:#374151;">
                    This is a test email. No expiry or due reminders are included.
                </p>
            </div>
        `;

    return `
        <!DOCTYPE html>
        <html>
        <head>
            <meta charset="UTF-8">
            <meta name="viewport" content="width=device-width, initial-scale=1.0">
            <title>Company Records &amp; Expiry Tracker</title>
        </head>

        <body style="margin:0;padding:0;background:#f3f4f6;font-family:Arial,Helvetica,sans-serif;color:#1f2937;">

            <div style="display:none;max-height:0;overflow:hidden;opacity:0;">
                Company expiry and due-date reminders requiring your attention.
            </div>

            <table role="presentation" cellpadding="0" cellspacing="0" border="0"
                width="100%" style="background:#f3f4f6;padding:24px 10px;">
                <tr>
                    <td align="center">

                        <table role="presentation" cellpadding="0" cellspacing="0" border="0"
                            width="100%" style="max-width:760px;background:#ffffff;border:1px solid #e5e7eb;border-radius:8px;overflow:hidden;">

                            <!-- Header -->
                            <tr>
                                <td style="background:#17365d;padding:28px 30px;text-align:center;">
                                    <h1 style="margin:0;font-size:22px;line-height:1.4;color:#ffffff;letter-spacing:0.5px;">
                                        AMIN INTERNATIONAL LIMITED
                                    </h1>
                                    <p style="margin:8px 0 0;font-size:14px;color:#dbeafe;">
                                        Company Records &amp; Expiry Tracker
                                    </p>
                                </td>
                            </tr>

                            <!-- Email body -->
                            <tr>
                                <td style="padding:28px 30px;">

                                    ${testNotice}

                                    <p style="margin:0 0 20px;font-size:14px;color:#6b7280;">
                                        Reminder Date:
                                        <strong style="color:#374151;">
                                            ${escapeHtml(displayDate(today))}
                                        </strong>
                                    </p>

                                    ${recordsSection}

                                    <div style="text-align:center;margin:28px 0 24px;">
                                        <a href="${APP_URL}"
                                            target="_blank"
                                            style="display:inline-block;background:#17365d;color:#ffffff;text-decoration:none;font-size:14px;font-weight:600;padding:14px 28px;border-radius:5px;">
                                            Open AIL Tracker
                                        </a>
                                    </div>

                                    <p style="margin:0;font-size:13px;line-height:1.7;color:#4b5563;">
                                        Please review the records in the tracker and update or renew them as required.
                                        Reminder emails may continue until the relevant record is updated or renewed.
                                    </p>

                                </td>
                            </tr>

                            <!-- Footer -->
                            <tr>
                                <td style="background:#f9fafb;border-top:1px solid #e5e7eb;padding:20px 30px;text-align:center;">
                                    <p style="margin:0 0 8px;font-size:12px;color:#6b7280;">
                                        This is an automated reminder from AIL Company Records &amp; Expiry Tracker.
                                    </p>
                                    <p style="margin:0;font-size:12px;color:#9ca3af;">
                                        Please do not reply directly to this automated email.
                                    </p>
                                    <p style="margin:12px 0 0;font-size:12px;">
                                        <a href="${APP_URL}" style="color:#17365d;text-decoration:none;">
                                            ${APP_URL}
                                        </a>
                                    </p>
                                </td>
                            </tr>

                        </table>

                    </td>
                </tr>
            </table>

        </body>
        </html>
    `;
}

// -------------------- DUPLICATE PREVENTION --------------------

function getSendLogId(date, email) {
    return crypto
        .createHash("sha256")
        .update(`${date}_${email}`)
        .digest("hex");
}

async function claimDailySend(db, admin, date, email, records) {
    const logRef = db
        .collection("email_reminder_logs")
        .doc(getSendLogId(date, email));

    return db.runTransaction(async (transaction) => {
        const snapshot = await transaction.get(logRef);

        if (snapshot.exists) {
            const existing = snapshot.data();

            if (
                existing.status === "sent" ||
                existing.status === "sending"
            ) {
                return {
                    allowed: false,
                    logRef,
                    status: existing.status,
                };
            }
        }

        transaction.set(
            logRef,
            {
                date,
                email,
                status: "sending",
                modules: [...new Set(records.map((record) => record.module))],
                recordCount: records.length,
                updatedAt: admin.firestore.FieldValue.serverTimestamp(),
            },
            { merge: true }
        );

        return {
            allowed: true,
            logRef,
            status: "sending",
        };
    });
}

async function markEmailFailed(db, admin, logRef, error) {
    try {
        await logRef.set(
            {
                status: "failed",
                error: String(error?.message || "Email send failed").slice(
                    0,
                    500
                ),
                updatedAt: admin.firestore.FieldValue.serverTimestamp(),
            },
            { merge: true }
        );
    } catch (logError) {
        console.error(
            "Could not update failed email log:",
            logError.message
        );
    }

    console.error("Email send failed:", error?.message || error);
}

// -------------------- SMTP SENDING --------------------

async function sendOneEmail(
    db,
    admin,
    email,
    records,
    today,
    isTest,
    displayDate,
    escapeHtml
) {
    const smtpPassword = process.env.SMTP_PASSWORD;

    if (!smtpPassword) {
        console.error(
            "Email sending blocked: SMTP_PASSWORD GitHub Secret is not configured."
        );
        return false;
    }

    const claim = await claimDailySend(db, admin, today, email, records);

    if (!claim.allowed) {
        console.log(
            `Skipped email for ${email}. Existing log status: ${claim.status}.`
        );
        return false;
    }

    const subject = isTest
        ? `TEST - Expiry Reminder (${today})`
        : `Expiry Reminder: ${records.length} record(s) require attention`;

    const transporter = nodemailer.createTransport({
        host: SMTP_HOST,
        port: SMTP_PORT,
        secure: SMTP_SECURE,
        auth: {
            user: SMTP_USER,
            pass: smtpPassword,
        },
        connectionTimeout: 30000,
        greetingTimeout: 30000,
        socketTimeout: 60000,
    });

    let result;

    try {
        result = await transporter.sendMail({
            from: `"AMIN INTERNATIONAL LIMITED" <${EMAIL_FROM}>`,
            to: email,
            subject,
            html: buildEmailHtml(
                records,
                today,
                isTest,
                displayDate,
                escapeHtml
            ),
            text: [
                "AMIN INTERNATIONAL LIMITED",
                "Company Records & Expiry Tracker",
                "",
                `Reminder Date: ${displayDate(today)}`,
                "",
                ...records.map(
                    (record) =>
                        `${record.module}: ${record.title} | ${displayDate(record.expiryDate)} | ${getReminderLabel(record)}`
                ),
                "",
                "Open AIL Tracker:",
                APP_URL,
            ].join("\n"),
        });
    } catch (error) {
        await markEmailFailed(db, admin, claim.logRef, error);

        try {
            await transporter.close();
        } catch {}

        return false;
    }

    try {
        await claim.logRef.update({
            status: "sent",
            smtpMessageId: result.messageId || null,
            sentAt: admin.firestore.FieldValue.serverTimestamp(),
            updatedAt: admin.firestore.FieldValue.serverTimestamp(),
        });

        console.log(`Email accepted by SMTP server for ${email}.`);

        try {
            await transporter.close();
        } catch {}

        return true;
    } catch (error) {
        console.error(
            `Email was accepted by SMTP for ${email}, but Firestore sent-log update failed. Manual log inspection is required:`,
            error.message
        );

        try {
            await transporter.close();
        } catch {}

        return false;
    }
}

module.exports = {
    getReminderLabel,
    sendOneEmail,
};