const admin = require("firebase-admin");

const {
    getTodayInIndia,
    getEmailTime,
    getRegularFrequency,
    isEmailTimeReached,
    isValidEmail,
    displayDate,
    escapeHtml,
} = require("./reminder-utils");

const {
    getUserDirectory,
    getAllExpiryRecords,
    buildConfiguredRecipients,
    getUniqueRecordsFromRecipientMap,
} = require("./reminder-routing");

const {
    getReminderLabel,
    sendOneEmail,
} = require("./reminder-email");

const serviceAccount = JSON.parse(
    process.env.FIREBASE_SERVICE_ACCOUNT_JSON || "{}"
);

if (!serviceAccount.project_id) {
    throw new Error("Missing Firebase service account configuration.");
}

const TEST_MODE =
    String(process.env.TEST_MODE || "true").toLowerCase() !== "false";

const TEST_EMAIL = String(process.env.TEST_EMAIL || "")
    .trim()
    .toLowerCase();

const FORCE_TEST_EMAIL =
    String(process.env.FORCE_TEST_EMAIL || "false").toLowerCase() === "true";

const ROUTING_DRY_RUN =
    String(process.env.ROUTING_DRY_RUN || "false").toLowerCase() === "true";

if (TEST_MODE && !isValidEmail(TEST_EMAIL)) {
    throw new Error(
        "TEST_MODE is ON. Configure a valid TEST_EMAIL GitHub Secret."
    );
}

admin.initializeApp({
    credential: admin.credential.cert(serviceAccount),
});

const db = admin.firestore();

// -------------------- SETTINGS --------------------

async function getReminderSettings() {
    const snapshot = await db
        .collection("app_settings")
        .doc("expiryReminders")
        .get();

    return snapshot.exists ? snapshot.data() : {};
}

// -------------------- MAIN --------------------

async function main() {
    const today = getTodayInIndia();
    const settings = await getReminderSettings();
    console.log("\n========== REMINDER SETTINGS CHECK ==========");

    console.log("Regular frequency:", getRegularFrequency(settings));

    console.log(
        "Module schedules:",
        JSON.stringify(
            Object.entries(settings.moduleSchedules || {}).map(
                ([moduleName, schedules]) => ({
                    module: moduleName,
                    schedules: Array.isArray(schedules)
                        ? schedules.map((schedule) => ({
                            daysBefore: schedule.daysBefore,
                            recipientCount: Array.isArray(schedule.recipients)
                                ? schedule.recipients.length
                                : 0,
                        }))
                        : [],
                })
            ),
            null,
            2
        )
    );

    console.log(
        "Module settings:",
        JSON.stringify(
            Object.entries(settings.moduleSettings || {}).map(
                ([moduleName, config]) => ({
                    module: moduleName,
                    enabled: config.enabled,
                    overdueEnabled: config.overdueEnabled,
                    overdueRecipientCount: Array.isArray(
                        config.overdueRecipients
                    )
                        ? config.overdueRecipients.length
                        : 0,
                })
            ),
            null,
        )
    );

    console.log("========== END SETTINGS CHECK ==========\n");

    const emailTime = getEmailTime(settings);
    const regularFrequencyDays = getRegularFrequency(settings);
    const timeCheck = isEmailTimeReached(emailTime);

    console.log(`India date: ${today}`);

    console.log(
        `Regular reminder frequency: every ${regularFrequencyDays} day(s)`
    );

    console.log(
        `Configured email time: ${emailTime} IST; current India time: ${timeCheck.currentTime} IST`
    );

    if (!timeCheck.reached) {
        console.log(
            `Email time not reached. Scheduled: ${emailTime} IST; current: ${timeCheck.currentTime} IST. Records will still be checked.`
        );
    } else if (!timeCheck.withinWindow) {
        console.log(
            `SEND WINDOW EXPIRED. Scheduled: ${emailTime} IST; current: ${timeCheck.currentTime} IST; elapsed: ${timeCheck.elapsedMinutes} minutes. Emails blocked, but records and routing will still be checked.`
        );
    } else {
        console.log(
            `Send window active. Scheduled: ${emailTime} IST; current: ${timeCheck.currentTime} IST; elapsed: ${timeCheck.elapsedMinutes} minutes.`
        );
    }

    // Read all valid expiry/due records.
    const records = await getAllExpiryRecords(db, today);

    console.log(`All valid expiry/due records found: ${records.length}`);

    const { usersByUid } = await getUserDirectory(db);

    // Build recipients using ONLY the saved Reminder Settings.
    const recipientMap = await buildConfiguredRecipients(
        records,
        settings,
        usersByUid,
        regularFrequencyDays
    );

    console.log("\n========== ROUTING PREVIEW ==========");

    if (!recipientMap.size) {
        console.log("No reminders are scheduled for today.");
    }

    for (const [email, recipientRecords] of recipientMap.entries()) {
        console.log(`Recipient: ${email}`);

        console.log(
            "Records:",
            recipientRecords
                .map(
                    (record) =>
                        `${record.module}: ${record.title} (${getReminderLabel(record)})`
                )
                .join(", ")
        );
    }

    console.log("========== END ROUTING PREVIEW ==========\n");

    // Block sending outside the allowed time window.
    if (!timeCheck.withinWindow) {
        console.log(
            "Outside the allowed email send window. Records and routing were checked, but no emails will be sent."
        );
        return;
    }

    // Dry run: show actual configured routing but send nothing.
    if (ROUTING_DRY_RUN) {
        console.log(
            "ROUTING DRY RUN COMPLETE. No emails were sent."
        );
        return;
    }

    // SAFE TEST MODE: only TEST_EMAIL receives the test email.
    if (TEST_MODE) {
        console.log(
            "SAFE TEST MODE is ON. Actual recipients will NOT receive emails."
        );

        const testRecords =
            getUniqueRecordsFromRecipientMap(recipientMap);

        console.log(
            `Today's configured reminder records: ${testRecords.length}`
        );

        if (!testRecords.length && !FORCE_TEST_EMAIL) {
            console.log(
                "No reminders are configured for today. Set FORCE_TEST_EMAIL=true only if you want an empty test email."
            );
            return;
        }

        await sendOneEmail(
            db,
            admin,
            TEST_EMAIL,
            testRecords,
            today,
            true,
            displayDate,
            escapeHtml
        );

        return;
    }

    // ---------------- PRODUCTION SEND ----------------

    if (!recipientMap.size) {
        console.log(
            "No eligible recipients for today's reminders. Check module schedules, enabled settings and recipient assignments."
        );
        return;
    }

    let sentCount = 0;

    for (const [email, recipientRecords] of recipientMap.entries()) {
        if (
            await sendOneEmail(
                db,
                admin,
                email,
                recipientRecords,
                today,
                false,
                displayDate,
                escapeHtml
            )
        ) {
            sentCount++;
        }
    }

    console.log(
        `Finished. Total records: ${records.length}; scheduled recipients: ${recipientMap.size}; new emails accepted: ${sentCount}.`
    );
}

main().catch((error) => {
    console.error("Expiry reminder job failed:", error);
    process.exitCode = 1;
});