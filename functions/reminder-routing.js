const { MODULE_CONFIG } = require("./reminder-config");

const {
    normalize,
    isValidEmail,
    firstValue,
    firstValidDate,
    toDateString,
    daysBetween,
} = require("./reminder-utils");

// -------------------- MODULE SETTINGS --------------------

function getModuleSettings(settings, moduleName) {
    const moduleSettings = settings?.moduleSettings?.[moduleName] || {};

    return {
        enabled: moduleSettings.enabled !== false,
        overdueEnabled: moduleSettings.overdueEnabled === true,
        overdueIntervalDays: Number(moduleSettings.overdueIntervalDays) || 2,
        overdueRecipients: Array.isArray(moduleSettings.overdueRecipients)
            ? [...new Set(moduleSettings.overdueRecipients.map(String))]
            : [],
    };
}

function getModuleSchedules(settings, moduleName) {
    const schedules = settings?.moduleSchedules?.[moduleName];

    if (!Array.isArray(schedules)) return [];

    return schedules
        .map((entry) => ({
            daysBefore: Number(entry.daysBefore),
            recipients: Array.isArray(entry.recipients)
                ? [...new Set(entry.recipients.map(String))]
                : [],
        }))
        .filter(
            (entry) =>
                Number.isInteger(entry.daysBefore) &&
                entry.daysBefore >= 0 &&
                entry.daysBefore <= 365
        );
}

// -------------------- USERS --------------------

async function getUserDirectory(db) {
    const snapshot = await db.collection("users").get();

    const usersByUid = new Map();
    const superAdmins = [];
    const admins = [];

    for (const document of snapshot.docs) {
        const data = document.data();

        const email = String(data.email || "").trim().toLowerCase();
        const active = data.active === true;
        const role = normalize(data.role);

        const isSuperAdmin =
            active && ["super admin", "superadmin"].includes(role);

        const isAdmin = active && role === "admin";

        const user = {
            uid: document.id,
            name: String(data.name || data.displayName || ""),
            email,
            role: String(data.role || ""),
            normalizedRole: role,
            active,
            isSuperAdmin,
        };

        usersByUid.set(document.id, user);

        if (active && isValidEmail(email)) {
            if (isSuperAdmin) {
                superAdmins.push(user);
            } else if (isAdmin) {
                admins.push(user);
            }
        }
    }

    return { usersByUid, superAdmins, admins };
}

// -------------------- MODULE MATCHING --------------------

function matchesModuleRecord(data, config) {
    // Strict category + type matching for Compliance, Machinery and Service.
    if (config.requiredCategory || config.requiredType) {
        const categoryMatches =
            !config.requiredCategory ||
            normalize(data.category) === normalize(config.requiredCategory);

        const typeMatches =
            !config.requiredType ||
            normalize(data.type) === normalize(config.requiredType);

        return categoryMatches && typeMatches;
    }

    // Existing matching behavior for other modules.
    const recordTypes = [
        data.type,
        data.category,
        data.module,
        data.recordType,
    ]
        .filter(Boolean)
        .map(normalize);

    return recordTypes.some((type) => config.allowedTypes.includes(type));
}

// -------------------- READ RECORDS --------------------

async function readModuleRecords(db, config, today) {
    const snapshot = await db.collection(config.collection).get();
    const records = [];

    for (const document of snapshot.docs) {
        const data = document.data();

        if (!matchesModuleRecord(data, config)) {
            continue;
        }

        const primary = firstValidDate(data, config.expiryFields || []);
        const expiryCandidates = [];

        if (primary.date) {
            expiryCandidates.push({
                expiryDate: primary.date,
                expiryField: primary.field,
            });
        }

        if (
            config.extraExpiryField &&
            normalize(data.amcApplicable) === "yes"
        ) {
            const extraDate = toDateString(data[config.extraExpiryField]);

            if (extraDate && extraDate !== primary.date) {
                expiryCandidates.push({
                    expiryDate: extraDate,
                    expiryField: config.extraExpiryField,
                });
            }
        }

        if (!expiryCandidates.length) {
            continue;
        }

        const title = firstValue(data, [
            "productName",
            "licenseName",
            "product",
            "item",
            "machineryName",
            "machineName",
            "vehicleName",
            "vehicleNo",
            "vehicleNumber",
            "policyNo",
            "certificateNo",
            "examinationType",
            "name",
            "title",
        ]);

        const company = firstValue(data, [
            "company",
            "companyName",
            "vendor",
            "supplier",
            "insuranceCompany",
            "insurerCompany",
            "serviceProvider",
            "companyVendor",
            "partnerCompany",
            "pucCentre",
            "pucCenter",
            "serviceCentre",
            "serviceCenter",
            "unit",
        ]);

        for (const candidate of expiryCandidates) {
            const daysLeft = daysBetween(today, candidate.expiryDate);

            records.push({
                id: document.id,
                recordKey: `${config.name}_${document.id}_${candidate.expiryField}`,
                module: config.name,
                title: String(title || "Record"),
                company: String(company || "Not specified"),
                expiryDate: candidate.expiryDate,
                expiryField: candidate.expiryField,
                daysLeft,
            });
        }
    }

    return records;
}

async function getAllExpiryRecords(db, today) {
    const results = await Promise.all(
        MODULE_CONFIG.map((config) => readModuleRecords(db, config, today))
    );

    return results.flat().sort((a, b) => a.daysLeft - b.daysLeft);
}

// -------------------- ROUTING HELPERS --------------------

function addRecordToRecipient(recipientMap, email, record) {
    const normalizedEmail = String(email || "").trim().toLowerCase();

    if (!isValidEmail(normalizedEmail)) return;

    if (!recipientMap.has(normalizedEmail)) {
        recipientMap.set(normalizedEmail, []);
    }

    const list = recipientMap.get(normalizedEmail);
    const key = record.recordKey || `${record.module}_${record.id}`;

    if (!list.some(
        (item) => (item.recordKey || `${item.module}_${item.id}`) === key
    )) {
        list.push(record);
    }
}

function isRegularReminderDue(daysLeft, daysBefore, frequencyDays) {
    if (daysLeft < 0 || daysLeft > daysBefore) return false;

    return (daysBefore - daysLeft) % frequencyDays === 0;
}

function isOverdueReminderDue(daysLeft, intervalDays) {
    if (daysLeft >= 0) return false;

    const overdueDays = Math.abs(daysLeft);

    // First overdue reminder: day 1.
    // Then repeat according to configured interval.
    return (overdueDays - 1) % intervalDays === 0;
}

function getActiveConfiguredRecipients(uids, usersByUid) {
    return [...new Set((Array.isArray(uids) ? uids : []).map(String))]
        .map((uid) => usersByUid.get(uid))
        .filter(
            (user) =>
                user &&
                user.active === true &&
                isValidEmail(user.email)
        );
}

async function buildConfiguredRecipients(
    records,
    settings,
    usersByUid,
    regularFrequencyDays
) {
    const recipientMap = new Map();

    for (const config of MODULE_CONFIG) {
        const moduleName = config.name;

        const moduleRecords = records.filter(
            (record) => record.module === moduleName
        );

        if (!moduleRecords.length) continue;

        const moduleSettings = getModuleSettings(settings, moduleName);

        // Module disabled: pause all reminder types.
        if (!moduleSettings.enabled) {
            console.log(`${moduleName}: module reminders are disabled.`);
            continue;
        }

        // ---------------- REGULAR REMINDERS ----------------

        const schedules = getModuleSchedules(settings, moduleName);

        for (const schedule of schedules) {
            const recipients = getActiveConfiguredRecipients(
                schedule.recipients,
                usersByUid
            );

            if (!recipients.length) continue;

            const scheduledRecords = moduleRecords.filter((record) =>
                isRegularReminderDue(
                    record.daysLeft,
                    schedule.daysBefore,
                    regularFrequencyDays
                )
            );

            for (const record of scheduledRecords) {
                for (const recipient of recipients) {
                    addRecordToRecipient(
                        recipientMap,
                        recipient.email,
                        record
                    );
                }
            }
        }

        // ---------------- OVERDUE REMINDERS ----------------

        if (!moduleSettings.overdueEnabled) {
            continue;
        }

        const overdueRecipients = getActiveConfiguredRecipients(
            moduleSettings.overdueRecipients,
            usersByUid
        );

        if (!overdueRecipients.length) continue;

        const intervalDays =
            moduleSettings.overdueIntervalDays > 0
                ? moduleSettings.overdueIntervalDays
                : 2;

        const overdueRecords = moduleRecords.filter((record) =>
            isOverdueReminderDue(record.daysLeft, intervalDays)
        );

        for (const record of overdueRecords) {
            for (const recipient of overdueRecipients) {
                addRecordToRecipient(
                    recipientMap,
                    recipient.email,
                    record
                );
            }
        }
    }

    return recipientMap;
}

function getUniqueRecordsFromRecipientMap(recipientMap) {
    const uniqueRecords = new Map();

    for (const records of recipientMap.values()) {
        for (const record of records) {
            const key = record.recordKey || `${record.module}_${record.id}`;

            if (!uniqueRecords.has(key)) {
                uniqueRecords.set(key, record);
            }
        }
    }

    return [...uniqueRecords.values()].sort(
        (a, b) => a.daysLeft - b.daysLeft
    );
}

module.exports = {
    getModuleSettings,
    getModuleSchedules,
    getUserDirectory,
    matchesModuleRecord,
    readModuleRecords,
    getAllExpiryRecords,
    addRecordToRecipient,
    isRegularReminderDue,
    isOverdueReminderDue,
    getActiveConfiguredRecipients,
    buildConfiguredRecipients,
    getUniqueRecordsFromRecipientMap,
};