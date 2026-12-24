/** Test fixture: what `GET /v1/staff/dashboard/shell` answers in the admin tests. */
export const SHELL = {
  shell: {
    twoPersonRequired: true,
    staff: { id: '0190a1b2-c3d4-7e5f-8a9b-0c1d2e3f9999', displayName: 'الهام رستمی', roleNameFa: 'مدیر کل' },
    counts: { desk: 3, deposits: 2, withdrawals: 0, kyc: 5, approvals: 3, delivery: 0, support: 0 },
    market: { open: true, closesAt: '2026-11-23T18:30:00.000Z', nextOpenAt: null },
    prices: [
      { instrument: 'GOLD_750', customerBuyToman: '24841000', customerSellToman: '24593000', stale: false },
      { instrument: 'EMAMI_COIN', customerBuyToman: '254600000', customerSellToman: '252100000', stale: false },
    ],
  },
};

/** Test fixture: the signed-in member (`GET /v1/staff/auth/me`) and the two-person switch, as they stand from the start. */
export const ME = { staff: { id: SHELL.shell.staff.id, permissions: ['second_approval_money_price', 'settings_staff'] } };
export const TWO_PERSON = { twoPerson: { required: true, changedAt: null, changedByName: null, canChange: true } };
