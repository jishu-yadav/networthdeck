export type LocaleCode = "en" | "hi";

export interface LocaleMeta {
  code: LocaleCode;
  nativeName: string;
  englishName: string;
  shortLabel: string;
  intlLocale: string;
  dir: "ltr" | "rtl";
}

export interface TranslationDictionary {
  brand: {
    name: string;
    tagline: string;
  };
  nav: {
    overview: string;
    holdings: string;
    checkin: string;
    goals: string;
    askAi: string;
    settings: string;
  };
  auth: {
    signIn: string;
    signUp: string;
    tryDemo: string;
    signOut: string;
    email: string;
    password: string;
    fullName: string;
    welcomeBack: string;
    createAccount: string;
    demoSubtitle: string;
  };
  dashboard: {
    netWorth: string;
    totalAssets: string;
    totalLiabilities: string;
    liquidNetWorth: string;
    debtToAsset: string;
    emergencyRunway: string;
    months: string;
    netWorthTrend: string;
    assetAllocation: string;
    rebalanceStatus: string;
    onTarget: string;
    overweight: string;
    underweight: string;
    monthlyCheckinCta: string;
    staleWarning: string;
    linkedPropertyEquity: string;
    excludedHoldings: string;
    unrealizedGain: string;
    monthlyEmi: string;
    weightedApr: string;
    liquidityMix: string;
    liquid: string;
    semiLiquid: string;
    illiquid: string;
  };
  holdings: {
    title: string;
    addHolding: string;
    all: string;
    assets: string;
    liabilities: string;
    updateValue: string;
    costBasis: string;
    lastUpdated: string;
    includeInNetWorth: string;
    excluded: string;
    noHoldings: string;
    save: string;
    cancel: string;
    deleteConfirm: string;
  };
  checkin: {
    title: string;
    subtitle: string;
    checkinDate: string;
    label: string;
    currentValue: string;
    newValue: string;
    projectedNetWorth: string;
    commitCheckin: string;
    importCsvTitle: string;
    previewCsv: string;
    commitCsv: string;
    aggregateByBroker: string;
  };
  goals: {
    title: string;
    addGoal: string;
    target: string;
    current: string;
    monthlySip: string;
    expectedReturn: string;
    eta: string;
    onTrack: string;
    behind: string;
    achieved: string;
    fireSimulator: string;
  };
  ai: {
    title: string;
    subtitle: string;
    placeholder: string;
    send: string;
    approveAndSave: string;
    discard: string;
    approved: string;
    discarded: string;
    pendingApproval: string;
    mcpTitle: string;
    generateToken: string;
    revoke: string;
    exportCsv: string;
  };
  assetClasses: Record<string, string>;
  liquidityTiers: Record<string, string>;
}
