'use client';

import React from 'react';

export function AccountScope({
  accountId,
  children,
}: {
  accountId: string | null;
  children: React.ReactNode;
}) {
  return <React.Fragment key={accountId ?? 'anonymous'}>{children}</React.Fragment>;
}
