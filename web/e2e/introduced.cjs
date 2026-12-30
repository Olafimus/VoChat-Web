// Karteikarte statt Tippen (Standard), solange der Test nichts anderes eingestellt hat.
// Alle Karten als „kennengelernt“ markieren: Diese Tests prüfen das Abfragen, nicht den Kennenlernschritt (intro.cjs).
module.exports = async (page) => {
  await page.waitForTimeout(400); // gebündeltes Speichern abwarten
  await page.evaluate(() => {
    if (!localStorage.getItem("vochat.learning")) localStorage.setItem("vochat.learning", JSON.stringify({ typing: false, typingDefault: true }));
  });
  await page.evaluate(
    () =>
      new Promise((resolve, reject) => {
        const open = indexedDB.open("vochat-device");
        open.onerror = () => reject(open.error);
        open.onsuccess = () => {
          const tx = open.result.transaction("rows", "readwrite");
          tx.objectStore("rows").openCursor(IDBKeyRange.bound("data/cards/", "data/cards/\uffff")).onsuccess = (e) => {
            const cursor = e.target.result;
            if (!cursor) return;
            cursor.update({ ...cursor.value, introducedAt: cursor.value.introducedAt ?? Date.now() });
            cursor.continue();
          };
          tx.oncomplete = () => {
            open.result.close();
            resolve();
          };
          tx.onerror = () => reject(tx.error);
        };
      }),
  );
  await page.reload({ waitUntil: "load" });
};
