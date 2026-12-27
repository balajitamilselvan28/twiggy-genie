// @vitest-environment jsdom

import React, { useState } from 'react';
import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { AccountScope } from './account-scope.js';

function AccountData() {
  const [message, setMessage] = useState('');
  return (
    <div>
      <span>{message || 'empty'}</span>
      <button onClick={() => setMessage('account-private state')}>Add private state</button>
    </div>
  );
}

describe('AccountScope', () => {
  it('remounts account-dependent UI state when the account changes or logs out', () => {
    const view = render(
      <AccountScope accountId="user-a">
        <AccountData />
      </AccountScope>,
    );
    fireEvent.click(screen.getByRole('button', { name: 'Add private state' }));
    expect(screen.getByText('account-private state')).toBeTruthy();

    view.rerender(
      <AccountScope accountId="user-b">
        <AccountData />
      </AccountScope>,
    );
    expect(screen.getByText('empty')).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: 'Add private state' }));
    view.rerender(
      <AccountScope accountId={null}>
        <AccountData />
      </AccountScope>,
    );
    expect(screen.getByText('empty')).toBeTruthy();
  });
});
