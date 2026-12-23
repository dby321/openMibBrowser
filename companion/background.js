// Opens the offline openMibBrowser companion app in a browser tab.
chrome.action.onClicked.addListener(function () {
  chrome.tabs.create({ url: chrome.runtime.getURL("app.html") });
});
