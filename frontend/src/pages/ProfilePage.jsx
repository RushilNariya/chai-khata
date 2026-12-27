import { useEffect, useState } from 'react';
import { Edit3, KeyRound, Save, Smartphone, Trash2, UserCircle } from 'lucide-react';
import { apiRequest } from '../api/client';
import { useAuth } from '../context/AuthContext';
import { Alert, Badge, Button, Card } from '../components/ui/CommonUI';

export function ProfilePage() {
  const { user, isAdmin, refreshUser } = useAuth();
  const [activeSection, setActiveSection] = useState(null); // null | 'name' | 'pin' | 'upi' | 'reset'
  const [globalMsg, setGlobalMsg] = useState('');
  const [globalErr, setGlobalErr] = useState('');

  const [name, setName] = useState(user?.name || '');
  const [profileSaving, setProfileSaving] = useState(false);

  const [currentPin, setCurrentPin] = useState('');
  const [newPin, setNewPin] = useState('');
  const [confirmPin, setConfirmPin] = useState('');
  const [pinSaving, setPinSaving] = useState(false);

  const [savedUpiId, setSavedUpiId] = useState('');
  const [upiId, setUpiId] = useState('');
  const [upiPin, setUpiPin] = useState('');
  const [confirmUpiModal, setConfirmUpiModal] = useState(false);
  const [upiSaving, setUpiSaving] = useState(false);

  const [confirmClearAll, setConfirmClearAll] = useState(false);
  const [clearingAll, setClearingAll] = useState(false);

  useEffect(() => {
    if (!isAdmin) return;
    apiRequest('/member/dashboard')
      .then((res) => {
        if (res?.adminUpiId !== undefined) {
          setSavedUpiId(res.adminUpiId || '');
          setUpiId(res.adminUpiId || '');
        }
      })
      .catch(() => {});
  }, [isAdmin]);

  const toggleSection = (key) => {
    setGlobalMsg('');
    setGlobalErr('');
    setConfirmClearAll(false);
    setConfirmUpiModal(false);
    setActiveSection((prev) => (prev === key ? null : key));
  };

  const handleProfileSave = async (e) => {
    e.preventDefault();
    setGlobalMsg('');
    setGlobalErr('');
    setProfileSaving(true);
    try {
      const res = await apiRequest('/auth/profile', {
        method: 'PUT',
        body: JSON.stringify({ name }),
      });
      await refreshUser();
      setGlobalMsg(res.message || 'Profile updated');
      setActiveSection(null);
    } catch (err) {
      setGlobalErr(err.message || 'Failed to update profile');
    } finally {
      setProfileSaving(false);
    }
  };

  const handlePinChange = async (e) => {
    e.preventDefault();
    setGlobalMsg('');
    setGlobalErr('');

    if (!/^\d{4,6}$/.test(newPin)) {
      setGlobalErr('New PIN must be 4 to 6 digits.');
      return;
    }
    if (newPin !== confirmPin) {
      setGlobalErr('New PIN and confirmation do not match.');
      return;
    }

    setPinSaving(true);
    try {
      const res = await apiRequest('/auth/change-pin', {
        method: 'PUT',
        body: JSON.stringify({ currentPin, newPin }),
      });
      setGlobalMsg(res.message || 'PIN changed successfully');
      setCurrentPin('');
      setNewPin('');
      setConfirmPin('');
      setActiveSection(null);
    } catch (err) {
      setGlobalErr(err.message || 'Failed to change PIN');
    } finally {
      setPinSaving(false);
    }
  };

  const handleUpiPrecheck = (e) => {
    e.preventDefault();
    setGlobalMsg('');
    setGlobalErr('');

    if (!/^\d{4,6}$/.test(upiPin)) {
      setGlobalErr('Enter your 4 to 6 digit security PIN to change UPI ID.');
      return;
    }
    const clean = upiId.trim();
    if (clean && !/^[a-zA-Z0-9._-]{2,}@[a-zA-Z0-9.-]{2,}$/.test(clean)) {
      setGlobalErr('Enter a valid UPI ID (e.g. princepatel7213@oksbi).');
      return;
    }
    setConfirmUpiModal(true);
  };

  const handleUpiConfirmedSave = async () => {
    setGlobalMsg('');
    setGlobalErr('');
    setUpiSaving(true);
    try {
      const res = await apiRequest('/khata/admin/upi', {
        method: 'PUT',
        body: JSON.stringify({ upi_id: upiId.trim(), currentPin: upiPin }),
      });
      setSavedUpiId(res.adminUpiId || '');
      setUpiId(res.adminUpiId || '');
      setUpiPin('');
      setConfirmUpiModal(false);
      setActiveSection(null);
      setGlobalMsg(res.message || 'UPI ID updated');
    } catch (err) {
      setConfirmUpiModal(false);
      setGlobalErr(err.message || 'Failed to update UPI ID');
    } finally {
      setUpiSaving(false);
    }
  };

  const handleClearAllData = async () => {
    setGlobalMsg('');
    setGlobalErr('');
    setClearingAll(true);
    try {
      const res = await apiRequest('/admin/database/clear-all', {
        method: 'POST',
        body: JSON.stringify({ confirm: 'CLEAR_ALL' }),
      });
      setConfirmClearAll(false);
      setActiveSection(null);
      setGlobalMsg(res.message);
    } catch (err) {
      setGlobalErr(err.message || 'Failed to clear data');
    } finally {
      setClearingAll(false);
    }
  };

  return (
    <div className="space-y-5 max-w-2xl">
      <div>
        <p className="text-[11px] font-semibold uppercase tracking-[0.18em] text-[#385B83]">
          Account Settings
        </p>
        <h2 className="text-2xl font-bold tracking-tight text-[#142B4A] mt-0.5">
          Profile &amp; Security
        </h2>
      </div>

      {globalErr && <Alert type="error">{globalErr}</Alert>}
      {globalMsg && <Alert type="success">{globalMsg}</Alert>}

      <Card glass elevated>
        <div className="flex flex-wrap items-center gap-3.5 pb-4 border-b border-[#E4EAF2]">
          <div className="w-12 h-12 rounded-2xl bg-[#142B4A] text-white flex items-center justify-center shadow-sm">
            <UserCircle className="w-6 h-6" strokeWidth={2} />
          </div>
          <div className="min-w-0">
            <p className="text-base font-bold text-[#142B4A] truncate">{user?.name}</p>
            <p className="text-xs text-[#385B83] font-mono">@{user?.username}</p>
          </div>
          <div className="ml-auto">
            <Badge tone={isAdmin ? 'navy' : 'success'}>{user?.role}</Badge>
          </div>
        </div>

        <div className="pt-4 grid grid-cols-1 sm:grid-cols-2 gap-2.5">
          <Button
            variant={activeSection === 'name' ? 'primary' : 'secondary'}
            onClick={() => toggleSection('name')}
            className="w-full justify-center"
          >
            <Edit3 className="w-4 h-4" />
            Edit Name
          </Button>
          <Button
            variant={activeSection === 'pin' ? 'primary' : 'secondary'}
            onClick={() => toggleSection('pin')}
            className="w-full justify-center"
          >
            <KeyRound className="w-4 h-4" />
            Change PIN
          </Button>
          {isAdmin && (
            <Button
              variant={activeSection === 'upi' ? 'primary' : 'secondary'}
              onClick={() => {
                setUpiId(savedUpiId);
                setUpiPin('');
                toggleSection('upi');
              }}
              className="w-full justify-center"
            >
              <Smartphone className="w-4 h-4" />
              Change UPI ID
            </Button>
          )}
          {isAdmin && (
            <Button
              variant="danger"
              onClick={() => toggleSection('reset')}
              className="w-full justify-center"
            >
              <Trash2 className="w-4 h-4" />
              Reset All Data
            </Button>
          )}
        </div>
      </Card>

      {activeSection === 'name' && (
        <Card elevated title="Edit Display Name">
          <form onSubmit={handleProfileSave} className="space-y-4">
            <input
              type="text"
              value={name}
              onChange={(e) => setName(e.target.value)}
              maxLength={100}
              required
              className="lg-input w-full px-3.5 py-2.5 rounded-xl text-sm"
            />
            <div className="flex gap-2">
              <Button type="submit" loading={profileSaving}>
                <Save className="w-4 h-4" />
                Save Name
              </Button>
              <Button type="button" variant="secondary" onClick={() => setActiveSection(null)}>
                Cancel
              </Button>
            </div>
          </form>
        </Card>
      )}

      {activeSection === 'pin' && (
        <Card elevated title="Change Security PIN" subtitle="Keep your 4–6 digit PIN private">
          <form onSubmit={handlePinChange} className="space-y-4">
            <div>
              <label className="block text-xs font-medium uppercase tracking-wider text-[#748197] mb-1.5">
                Current PIN
              </label>
              <input
                type="password"
                inputMode="numeric"
                maxLength={6}
                value={currentPin}
                onChange={(e) => setCurrentPin(e.target.value.replace(/\D/g, ''))}
                placeholder="••••"
                required
                className="lg-input w-full px-3.5 py-2.5 rounded-xl text-sm tracking-[0.35em]"
              />
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-medium uppercase tracking-wider text-[#748197] mb-1.5">
                  New PIN (4–6 digits)
                </label>
                <input
                  type="password"
                  inputMode="numeric"
                  maxLength={6}
                  value={newPin}
                  onChange={(e) => setNewPin(e.target.value.replace(/\D/g, ''))}
                  placeholder="••••"
                  required
                  className="lg-input w-full px-3.5 py-2.5 rounded-xl text-sm tracking-[0.35em]"
                />
              </div>
              <div>
                <label className="block text-xs font-medium uppercase tracking-wider text-[#748197] mb-1.5">
                  Confirm New PIN
                </label>
                <input
                  type="password"
                  inputMode="numeric"
                  maxLength={6}
                  value={confirmPin}
                  onChange={(e) => setConfirmPin(e.target.value.replace(/\D/g, ''))}
                  placeholder="••••"
                  required
                  className="lg-input w-full px-3.5 py-2.5 rounded-xl text-sm tracking-[0.35em]"
                />
              </div>
            </div>
            <div className="flex gap-2">
              <Button type="submit" loading={pinSaving}>
                <KeyRound className="w-4 h-4" />
                Save PIN
              </Button>
              <Button type="button" variant="secondary" onClick={() => setActiveSection(null)}>
                Cancel
              </Button>
            </div>
          </form>
        </Card>
      )}

      {isAdmin && activeSection === 'upi' && (
        <Card
          elevated
          title="Change UPI ID"
          subtitle={`Current UPI: ${savedUpiId || 'Not set'}`}
        >
          <form onSubmit={handleUpiPrecheck} className="space-y-4">
            <div>
              <label className="block text-xs font-medium uppercase tracking-wider text-[#748197] mb-1.5">
                Security PIN (Required)
              </label>
              <input
                type="password"
                inputMode="numeric"
                maxLength={6}
                value={upiPin}
                onChange={(e) => setUpiPin(e.target.value.replace(/\D/g, ''))}
                placeholder="••••"
                required
                className="lg-input w-full px-3.5 py-2.5 rounded-xl text-sm tracking-[0.35em]"
              />
            </div>
            <div>
              <label className="block text-xs font-medium uppercase tracking-wider text-[#748197] mb-1.5">
                New Google Pay / UPI ID
              </label>
              <input
                type="text"
                value={upiId}
                onChange={(e) => setUpiId(e.target.value)}
                placeholder="e.g. princepatel7213@oksbi"
                className="lg-input w-full px-3.5 py-2.5 rounded-xl text-sm font-mono"
              />
            </div>
            <div className="flex gap-2">
              <Button type="submit">Continue</Button>
              <Button type="button" variant="secondary" onClick={() => setActiveSection(null)}>
                Cancel
              </Button>
            </div>
          </form>
        </Card>
      )}

      {confirmUpiModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-[#142B4A]/35 backdrop-blur-xs">
          <div className="w-full max-w-xs">
            <Card className="lg-3d-card !border-[#DCE8F5]" title="Verify UPI ID">
              <p className="text-sm text-[#17263B] mb-2">
                Are you sure to use this UPI?
              </p>
              <p className="p-2.5 rounded-xl bg-[#F5F8FC] border border-[#E4EAF2] font-mono text-sm font-bold text-[#142B4A] text-center break-all mb-4">
                {upiId.trim() || '(Cleared)'}
              </p>
              <div className="grid grid-cols-2 gap-2.5">
                <Button type="button" loading={upiSaving} onClick={handleUpiConfirmedSave}>
                  Save UPI ID
                </Button>
                <Button
                  type="button"
                  variant="secondary"
                  disabled={upiSaving}
                  onClick={() => setConfirmUpiModal(false)}
                >
                  Cancel
                </Button>
              </div>
            </Card>
          </div>
        </div>
      )}

      {isAdmin && activeSection === 'reset' && (
        <Card
          elevated
          title="Reset All Data"
          subtitle="Clear all orders, expenses, shopkeeper payments, and balances to ₹0 while keeping all 6 login accounts"
        >
          {!confirmClearAll ? (
            <div className="flex gap-2">
              <Button
                type="button"
                variant="danger"
                onClick={() => setConfirmClearAll(true)}
              >
                <Trash2 className="w-4 h-4" />
                Clear All Orders &amp; Balances
              </Button>
              <Button type="button" variant="secondary" onClick={() => setActiveSection(null)}>
                Cancel
              </Button>
            </div>
          ) : (
            <div className="p-3.5 rounded-xl bg-[#D65D69]/8 border border-[#D65D69]/30 space-y-3">
              <p className="text-sm text-[#17263B] font-medium">
                Are you sure you want to delete all orders, shopkeeper history, and reset every balance to ₹0?
              </p>
              <div className="flex flex-wrap gap-2">
                <Button
                  type="button"
                  variant="danger"
                  loading={clearingAll}
                  onClick={handleClearAllData}
                >
                  Yes, Clear Everything
                </Button>
                <Button
                  type="button"
                  variant="secondary"
                  disabled={clearingAll}
                  onClick={() => setConfirmClearAll(false)}
                >
                  Cancel
                </Button>
              </div>
            </div>
          )}
        </Card>
      )}
    </div>
  );
}
