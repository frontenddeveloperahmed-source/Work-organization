/**
 * ============================================================================
 * طبقة التخزين السحابي عبر Firebase Firestore + النسخ الاحتياطي المحلي المشفر
 * - تربط بيانات كل قسم بمستند معزول تماماً تحت معرف المستخدم (user.uid)
 * - تشفر جميع البيانات محلياً عبر CryptoVault قبل إرسالها إلى Firestore
 * ============================================================================
 */
import { db, doc, getDoc, setDoc } from "./firebase-config.js";

export class StorageService {
  constructor(cryptoVault) {
    this.crypto = cryptoVault;
    this.currentUserUid = null;
  }

  setUserUid(uid) {
    this.currentUserUid = uid;
  }

  _getPaths(workspace) {
    if (!this.currentUserUid) {
      throw new Error('لم يتم تحديد هوية المستخدم.');
    }

    if (workspace === 'portfolio') {
      return {
        localKey: `fb_vault_${this.currentUserUid}_portfolio`,
        collectionName: 'users_vault',
        docId: `${this.currentUserUid}_portfolio`
      };
    }

    if (workspace === 'clients') {
      return {
        localKey: `fb_vault_${this.currentUserUid}_clients`,
        collectionName: 'users_vault',
        docId: `${this.currentUserUid}_clients`
      };
    }

    throw new Error(`مساحة عمل غير صالحة: ${workspace}`);
  }

  async loadWorkspaceData(workspace) {
    const { localKey, collectionName, docId } = this._getPaths(workspace);
    let encryptedPackage = null;

    if (navigator.onLine) {
      try {
        const docRef = doc(db, collectionName, docId);
        const docSnap = await getDoc(docRef);
        if (docSnap.exists()) {
          const data = docSnap.data();
          if (data && data.ciphertext) {
            encryptedPackage = data;
            localStorage.setItem(localKey, JSON.stringify(data));
          }
        }
      } catch (err) {
        console.warn(`[Firestore Read Warning] تعذر الجلب من السحابة للقسم (${workspace}):`, err);
      }
    }

    if (!encryptedPackage) {
      const rawLocal = localStorage.getItem(localKey);
      if (rawLocal) {
        encryptedPackage = JSON.parse(rawLocal);
      }
    }

    if (!encryptedPackage) {
      return [];
    }

    const decryptedArray = await this.crypto.decryptObject(encryptedPackage);
    return Array.isArray(decryptedArray) ? decryptedArray : [];
  }

  async saveWorkspaceData(workspace, projectsList) {
    const { localKey, collectionName, docId } = this._getPaths(workspace);

    const encryptedPackage = await this.crypto.encryptObject(projectsList);
    localStorage.setItem(localKey, JSON.stringify(encryptedPackage));

    if (navigator.onLine) {
      try {
        const docRef = doc(db, collectionName, docId);
        await setDoc(docRef, encryptedPackage);
        return { synced: true, mode: 'cloud' };
      } catch (err) {
        console.error('[Firestore Save Error]', err);
        return { synced: false, mode: 'offline-local' };
      }
    }

    return { synced: false, mode: 'offline-local' };
  }
}