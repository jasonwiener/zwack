class DIS {
    constructor(options) {
        options = options || { };
        this.name = options.name || 'Confidential Device';
        this.systemId = options.systemId || '0';
        this.modelNumber = options.modelNumber || '0.1';
        this.serialNumber = options.serialNumber || '0.1.0';
        this.firmwareRevision = options.firmwareRevision || '0.1.12';
        this.hardwareRevision = options.hardwareRevision || '0.1.1';
        this.softwareRevision = options.softwareRevision || '0.1.24';
        this.manufacturerName = options.manufacturerName || 'Confidential Inc';
        this.certification = options.certification || 0;
        this.pnpId = options.pnpId || 0;
    }
}

module.exports = DIS;