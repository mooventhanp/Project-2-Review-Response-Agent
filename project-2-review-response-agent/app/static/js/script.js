const state = { records: [] };
const $ = (id) => document.getElementById(id);

function escapeHtml(value) {
  return String(value ?? "").replace(/[&<>"']/g, (char) => ({
    "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;"
  })[char]);
}

function showToast(message) {
  const toast = $("toast");
  toast.textContent = message;
  toast.classList.add("show");
  window.clearTimeout(showToast.timer);
  showToast.timer = window.setTimeout(() => toast.classList.remove("show"), 2800);
}

function sentimentClass(value) {
  return `sentiment-${String(value || "neutral").toLowerCase()}`;
}

function statusClass(value) {
  return `status-${String(value || "pending").toLowerCase()}`;
}

function updateStats(records) {
  $("stat-total").textContent = records.length;
  $("stat-positive").textContent = records.filter(r => r.sentiment === "Positive").length;
  $("stat-negative").textContent = records.filter(r => ["Negative", "Mixed"].includes(r.sentiment)).length;
  $("stat-pending").textContent = records.filter(r => r.approval_status === "PENDING").length;
}

function renderInbox() {
  const query = $("search-input").value.trim().toLowerCase();
  const sentiment = $("sentiment-filter").value;
  const status = $("status-filter").value;

  const filtered = state.records.filter(record => {
    const searchable = [record.business_name, record.brand_name, record.review_text, record.response].join(" ").toLowerCase();
    return (!query || searchable.includes(query))
      && (sentiment === "all" || record.sentiment === sentiment)
      && (status === "all" || record.approval_status === status);
  });

  $("result-count").textContent = `${filtered.length} of ${state.records.length} responses`;
  if (!filtered.length) {
    $("inbox-body").innerHTML = '<tr><td colspan="5" class="empty-state">No matching responses. Try changing your filters or generate a new response.</td></tr>';
    return;
  }

  $("inbox-body").innerHTML = filtered.map(record => {
    const actions = record.approval_status === "PENDING"
      ? `<div class="action-group"><button class="mini-button approve" data-action="approve" data-id="${Number(record.id)}">Approve</button><button class="mini-button reject" data-action="reject" data-id="${Number(record.id)}">Reject</button></div>`
      : '<span class="muted-note">No action needed</span>';
    return `<tr>
      <td><div class="review-cell"><strong>${escapeHtml(record.business_name || "Business")}</strong><p>${escapeHtml(record.review_text || "")}</p></div></td>
      <td><span class="pill ${sentimentClass(record.sentiment)}">${escapeHtml(record.sentiment || "Neutral")}</span></td>
      <td><div class="response-cell">${escapeHtml(record.response || "")}</div></td>
      <td><span class="pill ${statusClass(record.approval_status)}">${escapeHtml(record.approval_status || "PENDING")}</span></td>
      <td>${actions}</td>
    </tr>`;
  }).join("");
}

async function loadResponses() {
  $("inbox-body").innerHTML = '<tr><td colspan="5" class="empty-state">Loading responses...</td></tr>';
  try {
    const response = await fetch("/api/responses");
    if (!response.ok) throw new Error("Could not load responses");
    state.records = await response.json();
    updateStats(state.records);
    renderInbox();
  } catch (error) {
    $("inbox-body").innerHTML = `<tr><td colspan="5" class="empty-state">${escapeHtml(error.message)}</td></tr>`;
    showToast(error.message);
  }
}

$("generate-form").addEventListener("submit", async (event) => {
  event.preventDefault();
  const button = $("generate-button");
  const reviewText = $("review").value.trim();
  if (!reviewText) return showToast("Please enter the customer review.");

  button.disabled = true;
  button.textContent = "Generating...";
  $("generated-result").classList.add("hidden");

  try {
    const response = await fetch("/api/generate", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        business_name: $("business").value.trim() || "Demo Store",
        brand_name: $("brand").value.trim() || "Demo Brand",
        category: $("category").value,
        language: $("language").value,
        review_text: reviewText
      })
    });
    const data = await response.json();
    if (!response.ok) throw new Error(data.detail || "Response generation failed");

    $("generated-result").innerHTML = `<strong>Suggested reply · ${escapeHtml(data.sentiment)} sentiment</strong>${escapeHtml(data.generated_response)}<p class="muted-note">Saved as ${escapeHtml(data.approval_status)} · Not published</p>`;
    $("generated-result").classList.remove("hidden");
    showToast("Response generated and added to the approval inbox.");
    await loadResponses();
  } catch (error) {
    showToast(error.message);
  } finally {
    button.disabled = false;
    button.textContent = "✧ Generate response";
  }
});

$("review-file").addEventListener("change", () => {
  const file = $("review-file").files[0];
  $("selected-file").textContent = file ? `${file.name} · ${(file.size / 1024).toFixed(1)} KB` : "No file selected";
});

$("upload-form").addEventListener("submit", async (event) => {
  event.preventDefault();
  const file = $("review-file").files[0];
  if (!file) return showToast("Choose a CSV or Excel file first.");

  const button = event.submitter;
  button.disabled = true;
  button.textContent = "Processing...";
  $("upload-result").textContent = "";

  try {
    const formData = new FormData();
    formData.append("file", file);
    const response = await fetch("/api/upload", { method: "POST", body: formData });
    const data = await response.json();
    if (!response.ok) throw new Error(data.detail || "Upload failed");
    $("upload-result").textContent = `${data.processed} review(s) processed successfully.`;
    showToast(`${data.processed} review(s) added to the inbox.`);
    $("upload-form").reset();
    $("selected-file").textContent = "No file selected";
    await loadResponses();
  } catch (error) {
    $("upload-result").textContent = error.message;
    showToast(error.message);
  } finally {
    button.disabled = false;
    button.textContent = "Upload and process";
  }
});

$("inbox-body").addEventListener("click", async (event) => {
  const button = event.target.closest("button[data-action]");
  if (!button) return;
  const id = button.dataset.id;
  const action = button.dataset.action;
  button.disabled = true;
  try {
    const response = await fetch(`/api/responses/${id}/${action}`, { method: "POST" });
    const data = await response.json();
    if (!response.ok) throw new Error(data.detail || `Could not ${action} response`);
    showToast(action === "approve" ? "Response approved." : "Response rejected.");
    await loadResponses();
  } catch (error) {
    showToast(error.message);
    button.disabled = false;
  }
});

$("search-input").addEventListener("input", renderInbox);
$("sentiment-filter").addEventListener("change", renderInbox);
$("status-filter").addEventListener("change", renderInbox);
$("refresh-button").addEventListener("click", loadResponses);
$("jump-compose").addEventListener("click", () => $("compose").scrollIntoView({ behavior: "smooth" }));

loadResponses();
