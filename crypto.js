/**
 * ============================================================================
 * وحدة التشفير المحلي (Zero-Knowledge AES-256-GCM Cryptography Module)
 * - لا تحتوي على أي كلمة مرور أو بيانات دخول ثابتة نهائياً
 * - تشتق مفتاح التشفير ديناميكياً من كلمة مرور المستخدم المسجل في Firebase
 * ============================================================================
 */
export class CryptoVault {
  constructor() {
    this.cryptoKey = null;
  }

  arrayBufferToBase64(buffer) {
    const bytes = new Uint8Array(buffer);
    let binary = '';
    for (let i = 0; i < bytes.byteLength; i++) {
      binary += String.fromCharCode(bytes[i]);
    }
    return window.btoa(binary);
  }

  base64ToUint8Array(base64) {
    const binary = window.atob(base64);
    const bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i++) {
      bytes[i] = binary.charCodeAt(i);
    }
    return bytes;
  }

  async deriveKeyFromSession(userUid, password) {
    const encoder = new TextEncoder();
    const keyMaterial = encoder.encode(`${userUid}::${password}`);
    const saltBytes = encoder.encode(`FIREBASE_VAULT_SALT_${userUid}`);

    const baseKey = await window.crypto.subtle.importKey(
      'raw',
      keyMaterial,
      { name: 'PBKDF2' },
      false,
      ['deriveKey']
    );

    this.cryptoKey = await window.crypto.subtle.deriveKey(
      {
        name: 'PBKDF2',
        salt: saltBytes,
        iterations: 310000,
        hash: 'SHA-256'
      },
      baseKey,
      { name: 'AES-GCM', length: 256 },
      false,
      ['encrypt', 'decrypt']
    );
  }

  async encryptObject(dataObj) {
    if (!this.cryptoKey) {
      throw new Error('الخزنة مقفلة: لا يوجد مفتاح تشفير نشط.');
    }

    const encoder = new TextEncoder();
    const plaintextBytes = encoder.encode(JSON.stringify(dataObj));
    const iv = window.crypto.getRandomValues(new Uint8Array(12));

    const ciphertextBuffer = await window.crypto.subtle.encrypt(
      { name: 'AES-GCM', iv: iv },
      this.cryptoKey,
      plaintextBytes
    );

    return {
      v: 3,
      alg: 'AES-256-GCM',
      iv: this.arrayBufferToBase64(iv.buffer),
      ciphertext: this.arrayBufferToBase64(ciphertextBuffer),
      updatedAt: new Date().toISOString()
    };
  }

  async decryptObject(encryptedPayload) {
    if (!this.cryptoKey) {
      throw new Error('الخزنة مقفلة: لا يمكن فك التشفير.');
    }
    if (!encryptedPayload || !encryptedPayload.iv || !encryptedPayload.ciphertext) {
      return null;
    }

    const iv = this.base64ToUint8Array(encryptedPayload.iv);
    const ciphertext = this.base64ToUint8Array(encryptedPayload.ciphertext);

    const decryptedBuffer = await window.crypto.subtle.decrypt(
      { name: 'AES-GCM', iv: iv },
      this.cryptoKey,
      ciphertext
    );

    const decoder = new TextDecoder();
    const jsonString = decoder.decode(decryptedBuffer);
    return JSON.parse(jsonString);
  }

  lock() {
    this.cryptoKey = null;
  }
}