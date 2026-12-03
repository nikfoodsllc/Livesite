'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { useAuth } from '@/contexts/AuthContext';
import { useCart } from '@/contexts/CartContext';
import type { IAddress } from '@/types/auth';

const ZIP_RE = /^\d{5}(-\d{4})?$/;

/**
 * Where the order goes: the signed-in customer's saved addresses (one is picked: the last chosen, else the default, else the first)
 * or, signed out, a zip code. Used by the "Deliver to" control in the header. Moved here unchanged from the old home-page
 * address box, so the picking rules and the zip check are the same.
 */
export function useDeliveryLocation(onZipSet?: () => void) {
  const { user } = useAuth();
  const { selectedAddressId, minOrderValue, updateAddress, updateZipcode } = useCart();

  const [addresses, setAddresses] = useState<IAddress[]>([]);
  const [isLoadingAddresses, setIsLoadingAddresses] = useState(false);
  // empty on the server and on the first browser paint (so both match), then the saved zip code is filled in
  const [zipcodeInput, setZipcodeInput] = useState('');
  const [savedZip, setSavedZip] = useState('');
  useEffect(() => {
    const saved = localStorage.getItem('selectedZipcode');
    if (saved) {
      setZipcodeInput(saved);
      setSavedZip(saved);
    }
  }, []);
  const [isValidatingZipcode, setIsValidatingZipcode] = useState(false);
  const [zipcodeError, setZipcodeError] = useState('');
  const hasAutoSelectedRef = useRef(false);

  const fetchAddresses = useCallback(async () => {
    if (!user) return;
    setIsLoadingAddresses(true);
    try {
      const token = localStorage.getItem('accessToken');
      if (!token) return;
      const response = await fetch('/api/address', { headers: { Authorization: `Bearer ${token}` } });
      if (!response.ok) return;
      const data = await response.json();
      if (data.success) setAddresses(Array.isArray(data.data?.items) ? data.data.items : []);
    } catch (err) {
      console.error('Error fetching addresses:', err);
    } finally {
      setIsLoadingAddresses(false);
    }
  }, [user]);

  useEffect(() => {
    if (user) void fetchAddresses();
    else setAddresses([]);
  }, [user, fetchAddresses]);

  // pick the stored address, else the default, else the first, once, and sync the cart / checkout
  useEffect(() => {
    if (!user || addresses.length === 0 || hasAutoSelectedRef.current) return;
    const storedId = localStorage.getItem('selectedAddressId') || selectedAddressId;
    const pick =
      (storedId ? addresses.find((a) => a._id?.toString() === storedId) : undefined) ||
      addresses.find((a) => a.isDefault === true) ||
      addresses[0];
    const id = pick?._id?.toString();
    if (!id) return;
    hasAutoSelectedRef.current = true;
    void updateAddress(id).catch((err) => console.error('Error auto-selecting delivery address:', err));
  }, [user, addresses, selectedAddressId, updateAddress]);

  const selectAddress = useCallback(
    (addressId: string) => {
      const chosen = addresses.find((a) => a._id?.toString() === addressId);
      if (!chosen) return;
      setZipcodeInput(chosen.postal_code);
      setZipcodeError('');
      void updateAddress(addressId).catch((err) => console.error('Error updating delivery address:', err));
    },
    [addresses, updateAddress]
  );

  const submitZipcode = async (): Promise<boolean> => {
    const zip = zipcodeInput.trim();
    if (!zip) {
      setZipcodeError('Please enter a zipcode');
      return false;
    }
    if (!ZIP_RE.test(zip)) {
      setZipcodeError('Invalid zipcode format');
      return false;
    }
    setIsValidatingZipcode(true);
    setZipcodeError('');
    try {
      const response = await fetch(`/api/zipcode-config?zipcode=${encodeURIComponent(zip)}`);
      if (!response.ok) {
        const errorData = await response.json().catch(() => ({}));
        throw new Error(errorData.message || errorData.error || 'This zipcode is not serviceable');
      }
      const data = await response.json();
      if (data.success && data.data) {
        await updateZipcode(zip);
        setSavedZip(zip);
        onZipSet?.();
        return true;
      }
      setZipcodeError(data.message || data.error || 'This zipcode is not serviceable');
      return false;
    } catch (err) {
      setZipcodeError(err instanceof Error ? err.message : 'This zipcode is not serviceable');
      return false;
    } finally {
      setIsValidatingZipcode(false);
    }
  };

  const selected = addresses.find((a) => a._id?.toString() === selectedAddressId) ?? null;

  return {
    user,
    addresses,
    isLoadingAddresses,
    hasSavedAddresses: !!user && addresses.length > 0,
    selectedAddressId,
    selected,
    selectAddress,
    zipcodeInput,
    setZipcodeInput: (v: string) => {
      setZipcodeInput(v);
      setZipcodeError('');
    },
    zipcodeError,
    isValidatingZipcode,
    submitZipcode,
    savedZip,
    zipLooksValid: ZIP_RE.test(zipcodeInput.trim()),
    minOrderValue,
  };
}
