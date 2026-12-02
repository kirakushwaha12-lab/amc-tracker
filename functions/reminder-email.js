const nodemailer = require("nodemailer");
const crypto = require("node:crypto");

const SMTP_HOST = process.env.SMTP_HOST || "smtp.gmail.com";
const SMTP_PORT = Number(process.env.SMTP_PORT || 465);
const SMTP_SECURE =
    String(process.env.SMTP_SECURE || "true").toLowerCase() === "true";

const SMTP_USER = process.env.SMTP_USER || "info@aminint.com";
const EMAIL_FROM = process.env.EMAIL_FROM || "info@aminint.com";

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
        .map(
            (record) => `
        <tr>
            <td>${escapeHtml(record.module)}</td>
            <td>${escapeHtml(record.title)}</td>
            <td>${escapeHtml(record.company)}</td>
            <td>${escapeHtml(displayDate(record.expiryDate))}</td>
            <td>${escapeHtml(getReminderLabel(record))}</td>
        </tr>
    `
        )
        .join("");

    return `
        <div style="font-family:Arial,sans-serif;color:#1f2937">
            <h2>AMIN INTERNATIONAL LIMITED</h2>
            <h3>Company Records &amp; Expiry Tracker</h3>

            ${
                isTest
                    ? "<p><strong>TEST EMAIL:</strong> This message is for testing only. Actual recipient routing is not being tested.</p>"
                    : ""
            }

            <p>Date: ${escapeHtml(displayDate(today))}</p>

            <p>
                ${
                    records.length
                        ? "The following records require your attention:"
                        : "This is a test email. No reminders are due today."
                }
            </p>

            ${
                records.length
                    ? `
                <table cellpadding="8" cellspacing="0" border="1"
                    style="border-collapse:collapse;width:100%">
                    <thead>
                        <tr>
                            <th>Module</th>
                            <th>Record</th>
                            <th>Company / Vendor / Unit</th>
                            <th>Expiry / Due Date</th>
                            <th>Reminder</th>
                        </tr>
                    </thead>
                    <tbody>${rows}</tbody>
                </table>
            `
                    : ""
            }

            <p>Please review the Company Records &amp; Expiry Tracker as needed.</p>
        </div>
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
        ? `TEST — Expiry Reminder (${today})`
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