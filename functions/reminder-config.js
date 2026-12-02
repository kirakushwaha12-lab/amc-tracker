// -------------------- MODULE CONFIGURATION --------------------

const MODULE_CONFIG = [
    {
        name: "AMC",
        collection: "it_devices",
        allowedTypes: ["amc"],
        expiryFields: ["endDate"],
    },
    {
        name: "Warranty",
        collection: "it_devices",
        allowedTypes: ["warranty"],
        expiryFields: [
            "warrantyExpiry",
            "warrantyExpired",
            "endDate",
            "expiryDate",
        ],
    },
    {
        name: "Software License",
        collection: "it_devices",
        allowedTypes: ["software license"],
        expiryFields: ["expiryDate"],
    },
    {
        name: "Insurance",
        collection: "vehicles",
        allowedTypes: ["insurance"],
        expiryFields: ["expiryDate"],
    },
    {
        name: "Pollution",
        collection: "vehicles",
        allowedTypes: ["pollution"],
        expiryFields: [
            "expiryDate",
            "pollutionExpiryDate",
        ],
    },
    {
        name: "Compliance",
        collection: "compliance_records",
        requiredCategory: "Compliance",
        requiredType: "Compliance",
        expiryFields: [
            "validTill",
            "validUntil",
            "validTillDate",
            "expiryDate",
            "endDate",
        ],
    },
    {
        name: "Machinery",
        collection: "machinery_records",
        requiredCategory: "Machinery",
        requiredType: "Machinery",
        expiryFields: ["nextDueDate"],
        extraExpiryField: "amcEndDate",
    },
    {
        name: "Service",
        collection: "vehicles",
        requiredCategory: "Vehicles",
        requiredType: "Service",
        expiryFields: ["nextServiceDueDate"],
    },
];

// -------------------- EXPORTS --------------------

module.exports = {
    MODULE_CONFIG,
};