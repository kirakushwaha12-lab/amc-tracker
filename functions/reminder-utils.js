const TIME_ZONE = "Asia/Kolkata";
const DEFAULT_EMAIL_TIME = "09:30";
const EMAIL_SEND_WINDOW_MINUTES = 180;

// -------------------- DATE HELPERS --------------------

function dateInIndia(date) {
    if (!(date instanceof Date) || Number.isNaN(date.getTime())) return "";

    const parts = new Intl.DateTimeFormat("en-CA", {
        timeZone: TIME_ZONE,
        year: "numeric",
        month: "2-digit",
        day: "2-digit",
    }).formatToParts(date);

    const values = {};
    for (const part of parts) values[part.type] = part.value;

    return `${values.year}-${values.month}-${values.day}`;
}

function isValidDateString(value) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;

    const [year, month, day] = value.split("-").map(Number);
    const date = new Date(Date.UTC(year, month - 1, day));

    return (
        date.getUTCFullYear() === year &&
        date.getUTCMonth() === month - 1 &&
        date.getUTCDate() === day
    );
}

function getTodayInIndia() {
    return dateInIndia(new Date());
}

function toDateString(value) {
    if (!value) return "";

    if (typeof value === "string") {
        const match = value.match(/^(\d{4}-\d{2}-\d{2})/);

        if (match) {
            return isValidDateString(match[1]) ? match[1] : "";
        }

        const parsed = new Date(value);
        return Number.isNaN(parsed.getTime()) ? "" : dateInIndia(parsed);
    }

    if (typeof value.toDate === "function") {
        return dateInIndia(value.toDate());
    }

    if (value instanceof Date) {
        return dateInIndia(value);
    }

    if (typeof value === "object" && Number.isFinite(value.seconds)) {
        return dateInIndia(new Date(value.seconds * 1000));
    }

    return "";
}

function daysBetween(from, to) {
    const [fy, fm, fd] = from.split("-").map(Number);
    const [ty, tm, td] = to.split("-").map(Number);

    return (
        Date.UTC(ty, tm - 1, td) -
        Date.UTC(fy, fm - 1, fd)
    ) / 86400000;
}

// -------------------- VALUE HELPERS --------------------

function firstValue(data, keys) {
    for (const key of keys) {
        if (
            data[key] !== undefined &&
            data[key] !== null &&
            data[key] !== ""
        ) {
            return data[key];
        }
    }

    return "";
}

function firstValidDate(data, keys) {
    for (const key of keys) {
        const date = toDateString(data[key]);

        if (date) {
            return { date, field: key };
        }
    }

    return { date: "", field: "" };
}

function normalize(value) {
    return String(value || "")
        .trim()
        .toLowerCase()
        .replace(/[_-]/g, " ")
        .replace(/\s+/g, " ");
}

function isValidEmail(email) {
    return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(
        String(email || "").trim()
    );
}

function displayDate(value) {
    if (!value || !isValidDateString(value)) return "Not available";

    const [year, month, day] = value.split("-");
    return `${day}-${month}-${year}`;
}

function escapeHtml(value) {
    return String(value ?? "").replace(/[&<>"']/g, (c) => ({
        "&": "&amp;",
        "<": "&lt;",
        ">": "&gt;",
        '"': "&quot;",
        "'": "&#39;",
    })[c]);
}

// -------------------- TIME HELPERS --------------------

function getEmailTime(settings) {
    const value = String(
        settings?.emailTime || DEFAULT_EMAIL_TIME
    ).trim();

    return /^([01]\d|2[0-3]):(00|15|30|45)$/.test(value)
        ? value
        : DEFAULT_EMAIL_TIME;
}

function getRegularFrequency(settings) {
    const allowed = [1, 2, 3, 4, 5, 7, 10, 15, 30];
    const value = Number(settings?.regularFrequencyDays);

    return allowed.includes(value) ? value : 2;
}

function getCurrentTimeInIndia() {
    const parts = new Intl.DateTimeFormat("en-GB", {
        timeZone: TIME_ZONE,
        hour: "2-digit",
        minute: "2-digit",
        hourCycle: "h23",
    }).formatToParts(new Date());

    const values = {};
    for (const part of parts) values[part.type] = part.value;

    return `${values.hour}:${values.minute}`;
}

function isEmailTimeReached(emailTime) {
    const currentTime = getCurrentTimeInIndia();

    const [scheduledHour, scheduledMinute] = emailTime
        .split(":")
        .map(Number);

    const [currentHour, currentMinute] = currentTime
        .split(":")
        .map(Number);

    const scheduledMinutes =
        scheduledHour * 60 + scheduledMinute;

    const currentMinutes =
        currentHour * 60 + currentMinute;

    const elapsedMinutes = currentMinutes - scheduledMinutes;

    return {
        reached: elapsedMinutes >= 0,
        withinWindow:
            elapsedMinutes >= 0 &&
            elapsedMinutes <= EMAIL_SEND_WINDOW_MINUTES,
        currentTime,
        elapsedMinutes,
    };
}

// -------------------- EXPORTS --------------------

module.exports = {
    TIME_ZONE,
    DEFAULT_EMAIL_TIME,
    EMAIL_SEND_WINDOW_MINUTES,

    dateInIndia,
    isValidDateString,
    getTodayInIndia,
    toDateString,
    daysBetween,

    firstValue,
    firstValidDate,
    normalize,
    isValidEmail,
    displayDate,
    escapeHtml,

    getEmailTime,
    getRegularFrequency,
    getCurrentTimeInIndia,
    isEmailTimeReached,
};