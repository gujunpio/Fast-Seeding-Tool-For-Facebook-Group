/**
 * Centralized Vietnamese UI strings for the simplified Team WebApp.
 */
export const vi = {
  app: {
    name: "Fast Seeding For Facebook",
    tagline: "Trợ lý đăng tin tuyển dụng",
    subtitle: "WebApp hỗ trợ tạo biến thể AI & đăng nhóm thủ công",
    creditAuthor: "Phát triển bởi Đỗ Văn Minh Hiếu - MKT KOS",
    creditContact: "Liên hệ đóng góp tại 0868 580 988",
    loading: "Đang tải dữ liệu...",
    roleAdmin: "Quản trị viên",
    roleMember: "Thành viên",
    adminSectionLabel: "Quản trị (Admin)",
    changePasswordButton: "Đổi mật khẩu",
    logoutButton: "Đăng xuất",
    aiReadyBadge: (model: string) => `AI sẵn sàng: ${model}`,
    aiMissingKeyMember:
      "Tài khoản chưa được gán khóa API riêng (vui lòng liên hệ Admin)",
    aiNotReadyAdmin: "Chưa cấu hình AI (Admin cần thiết lập trong Cài đặt)",
  },
  auth: {
    title: "Đăng nhập hệ thống",
    subtitle:
      "Nhập tài khoản do quản trị viên cung cấp để soạn bài, tạo biến thể AI và đăng nhóm.",
    usernameLabel: "Tên đăng nhập",
    usernamePlaceholder: "Ví dụ: admin hoặc lan.tuyendung",
    passwordLabel: "Mật khẩu",
    passwordPlaceholder: "Nhập mật khẩu...",
    showPassword: "Hiện",
    hidePassword: "Ẩn",
    submitButton: "Đăng nhập",
    submitting: "Đang đăng nhập...",
    footerNote:
      "Mỗi thành viên sử dụng tài khoản và khóa API riêng do Admin cấp phát trên máy chủ.",
    changePasswordTitle: "Đổi mật khẩu tài khoản",
    currentPasswordLabel: "Mật khẩu hiện tại",
    newPasswordLabel: "Mật khẩu mới",
    newPasswordPlaceholder: "Tối thiểu 4 ký tự...",
    confirmPasswordLabel: "Nhập lại mật khẩu mới",
    confirmPasswordPlaceholder: "Nhập lại mật khẩu mới...",
    changePasswordSubmit: "Lưu mật khẩu mới",
    changePasswordSaving: "Đang cập nhật...",
    changePasswordCancel: "Đóng",
    changePasswordSuccess: "Đã đổi mật khẩu thành công!",
    passwordMismatchError: "Mật khẩu nhập lại không khớp.",
    passwordTooShortError: "Mật khẩu mới phải có tối thiểu 4 ký tự.",
  },
  nav: {
    ariaLabel: "Điều hướng chính",
    compose: "Soạn bài",
    today: "Đăng bài",
    groups: "Nhóm",
    members: "Thành viên",
    prompts: "Prompt",
    settings: "Cài đặt",
  },
  members: {
    title: "Quản lý thành viên & Khóa API riêng (Admin)",
    description:
      "Tạo tài khoản riêng cho từng nhân viên và gắn mỗi người một khóa API riêng để theo dõi, kiểm soát chi phí AI theo từng cá nhân.",
    providerNotice: (providerLabel: string, model: string) =>
      `Nhà cung cấp đang dùng chung: ${providerLabel}${model ? ` • Model cố định: ${model}` : " (chưa chọn model cố định trong Cài đặt)"}. Khóa API gắn cho mỗi thành viên cần thuộc nhà cung cấp này.`,
    createTitle: "Tạo tài khoản thành viên mới",
    displayNameLabel: "Tên hiển thị",
    displayNamePlaceholder: "Ví dụ: Nguyễn Lan",
    usernameLabel: "Tên đăng nhập (không dấu, không khoảng trắng)",
    usernamePlaceholder: "Ví dụ: lan.hr",
    passwordLabel: "Mật khẩu ban đầu (tối thiểu 4 ký tự)",
    passwordPlaceholder: "Nhập mật khẩu cho nhân viên...",
    apiKeyLabel: "Khóa API riêng của thành viên này",
    apiKeyPlaceholder: "Dán khóa API riêng cấp cho thành viên...",
    apiKeyHint:
      "Khi lưu, hệ thống sẽ tự động kiểm tra kết nối khóa API này và mã hóa an toàn trên máy chủ. Thành viên không thể xem được khóa gốc.",
    createButton: "Tạo tài khoản & Kiểm tra khóa API",
    creatingButton: "Đang kiểm tra & tạo tài khoản...",
    listTitle: (count: number) => `Danh sách thành viên (${count} tài khoản)`,
    emptyList:
      "Chưa có tài khoản thành viên nào. Hãy tạo tài khoản đầu tiên ở khung phía trên.",
    statusActive: "Đang hoạt động",
    statusLocked: "Đang tạm khóa",
    keyAssignedBadge: (preview: string) => `Khóa API riêng: ${preview}`,
    keyMissingBadge: "Chưa gán khóa API (không thể gọi AI)",
    currentPasswordRowLabel: "Mật khẩu:",
    showPasswordButton: "Hiện",
    hidePasswordButton: "Ẩn",
    passwordNotStored: "Chưa lưu bản xem (cập nhật 1 lần để hiển thị)",
    editButton: "Cập nhật khóa / Mật khẩu",
    closeEditButton: "Đóng",
    lockButton: "Tạm khóa",
    unlockButton: "Mở khóa",
    deleteButton: "Xóa",
    confirmDelete: (name: string, username: string) =>
      `Bạn có chắc muốn xóa tài khoản "${name}" (@${username})? Toàn bộ chiến dịch và danh sách nhóm của tài khoản này cũng sẽ bị xóa.`,
    editDisplayNameLabel: "Tên hiển thị",
    editApiKeyLabel: "Thay khóa API riêng mới (để trống nếu giữ khóa cũ)",
    editApiKeyPlaceholder: "Dán khóa API mới để kiểm tra & cập nhật...",
    editPasswordLabel: "Đặt lại mật khẩu mới (để trống nếu giữ mật khẩu cũ)",
    editPasswordPlaceholder: "Tối thiểu 4 ký tự...",
    saveChangesButton: "Lưu thay đổi",
    savingChangesButton: "Đang kiểm tra & lưu...",
    statusCreated: (name: string) =>
      `Đã tạo thành công tài khoản "${name}" và xác thực khóa API.`,
    statusCreatedNoKey: (name: string) =>
      `Đã tạo tài khoản "${name}" (chưa gắn khóa API — bạn có thể gắn sau).`,
    statusUpdated: (name: string) => `Đã cập nhật tài khoản "${name}".`,
    statusDeleted: (name: string) => `Đã xóa tài khoản "${name}".`,
    validationShortPassword: "Mật khẩu phải có ít nhất 4 ký tự.",
  },
  compose: {
    title: "Soạn bài & Ghép biến thể",
    description:
      "Soạn 3 phần bài tuyển dụng, sinh biến thể tự động và kéo ngang chọn ghép các tổ hợp biến thể.",
    campaignBarTitle: "Chiến dịch",
    campaignSelectLabel: "Chọn chiến dịch đã lưu",
    newCampaignButton: "+ Chiến dịch mới",
    campaignNameLabel: "Tên chiến dịch",
    campaignNamePlaceholder: "Ví dụ: Tuyển công nhân KCN Đại An",
    saveCampaignButton: "Lưu chiến dịch",
    savingCampaign: "Đang lưu...",
    savedBadge: "Đã lưu",
    hookLabel: "1. Mở đầu (Hook)",
    hookHint: "Dòng thu hút chú ý đầu tiên.",
    bodyLabel: "2. Nội dung chính (Lương, thưởng, quyền lợi)",
    bodyHint: "Mức lương, phụ cấp, thời gian, địa điểm làm việc.",
    ctaLabel: "3. Kêu gọi hành động (CTA)",
    ctaHint: "Số điện thoại, cách thức liên hệ ứng tuyển.",
    autoEmojiToggle: "Tự động thêm icon bởi AI",
    toolbar: {
      ariaLabel: "Định dạng văn bản",
      h1: "H1",
      h2: "H2",
      bold: "Đậm",
      italic: "Nghiêng",
      bulletList: "Danh sách",
    },
    creativityLabel: "Mức sáng tạo",
    creativityOptions: {
      light: "Nhẹ (giữ cấu trúc, đổi từ)",
      medium: "Trung bình (viết lại câu tự nhiên)",
      high: "Cao (đổi góc tiếp cận)",
    },
    variantCountLabel: "Số biến thể mỗi phần (1–5)",
    generateAllButton: "Tạo biến thể AI cho cả 3 phần",
    generatePartButton: "Tạo riêng phần này",
    generating: "Đang gọi AI...",
    carouselsTitle: "Các biến thể theo 3 phần (kéo ngang từng hàng để xem & chọn)",
    carouselsEmpty:
      'Chưa có biến thể nào. Hãy điền 3 phần phía trên rồi nhấn "Tạo biến thể AI cho cả 3 phần".',
    partTitles: {
      hook: "Phần 1: Mở đầu (Hook)",
      body: "Phần 2: Nội dung chính (Body)",
      cta: "Phần 3: Kêu gọi hành động (CTA)",
    },
    prevSlide: "◀ Trước",
    nextSlide: "Tiếp ▶",
    originalBadge: "Bản gốc",
    variantBadge: (n: number) => `Biến thể #${n}`,
    selectedForCombine: "Đang chọn ghép",
    pickForCombine: "Chọn ghép",
    includeInRotation: "Dùng xoay vòng",
    editButton: "Sửa",
    saveEditButton: "Lưu",
    cancelEditButton: "Hủy",
    regenerateButton: "Tạo lại",
    warningBadge: (n: number) => `Cảnh báo số liệu (${n})`,
    combinerTitle: "Xem thử tổ hợp biến thể",
    combinerDesc:
      "Tất cả các biến thể đang bật \"Dùng xoay vòng\" ở 3 phần sẽ tự động ghép xoay vòng công bằng với nhau khi chuyển sang tab Đăng bài.",
    shuffleComboButton: "Xem tổ hợp khác",
    copyComboButton: "Sao chép bài ghép này (giữ H1/H2/Đậm/Nghiêng)",
    goToTodayButton: (comboCount: number) =>
      `Chuyển ${comboCount} tổ hợp sang Đăng bài →`,
    statusSaved: "Đã lưu chiến dịch.",
    statusSavedWithReplacements: (summary: string) =>
      `Đã lưu chiến dịch và tự động thay thế các từ cần tránh: ${summary}.`,
    statusVariantSavedWithReplacements: (summary: string) =>
      `Đã lưu biến thể và tự động thay thế các từ cần tránh: ${summary}.`,
    statusGenerated: "Đã tạo xong biến thể AI cho các phần.",
    statusCopiedCombo:
      "Đã sao chép bài ghép (giữ đầy đủ H1, H2, in đậm, in nghiêng và không cách dòng thừa).",
    validationEmptyPart: (label: string) =>
      `Phần "${label}" đang trống. Vui lòng nhập nội dung trước khi tạo biến thể.`,
  },
  today: {
    title: "Đăng bài",
    description:
      "Xoay vòng các tổ hợp biến thể qua danh sách nhóm. Sao chép giữ nguyên H1, H2, chữ Đậm, Nghiêng và xuống dòng khít gọn.",
    campaignLabel: "Chiến dịch đang đăng",
    limitLabel: "Số bài muốn đăng lượt này (để trống = Không giới hạn)",
    limitPlaceholder: "Không giới hạn",
    unlimitedBadge: "Không giới hạn số bài",
    progressBadge: (done: number, total: number) =>
      `Đã xong ${done}/${total} nhóm`,
    resetProgressButton: "Làm mới lượt đăng",
    noGroupsNotice:
      'Chưa có nhóm nào trong danh sách. Hãy sang tab "Nhóm" để dán danh sách link nhóm trước.',
    noVariantsNotice:
      'Chiến dịch này chưa có nội dung hoặc biến thể được chọn. Hãy soạn bài ở tab "Soạn bài" trước.',
    currentGroupTitle: (index: number, total: number) =>
      `Nhóm hiện tại (#${index}/${total})`,
    comboBadge: (index: number, total: number) =>
      `Tổ hợp #${index}/${total}`,
    copyPostButton: "Sao chép bài (C)",
    openGroupButton: "Mở nhóm ↗",
    doneNextButton: "Xong, sang nhóm tiếp theo (Enter)",
    skipButton: "Bỏ qua (S)",
    sideWindowLabel:
      "Mở nhóm ở cửa sổ song song tách riêng (tự đặt bên cạnh WebApp, không chồng tab)",
    shortcutsHint:
      "Phím tắt nhanh (tự tắt khi đang gõ vào ô nhập): Enter = Xong & mở nhóm kế • C = Sao chép bài • S = Bỏ qua",
    mediaTitle:
      "Ảnh đính kèm (lưu 100% trên máy cá nhân, không tải lên máy chủ — bấm sao chép rồi Ctrl+V vào Facebook)",
    addMediaButton: "+ Chọn ảnh từ máy",
    suggestedMedia: "Ít dùng nhất",
    copyImageButton: "Sao chép ảnh",
    deleteMediaButton: "Xóa",
    groupQueueTitle: "Danh sách nhóm trong lượt đăng",
    doneStatus: "Đã đăng",
    skippedStatus: "Bỏ qua",
    waitingStatus: "Chờ đăng",
    statusCopied:
      "Đã sao chép bài viết (giữ nguyên H1, H2, Đậm, Nghiêng, gạch đầu dòng gọn gàng).",
    statusCopiedImage: (name: string) =>
      `Đã sao chép ảnh "${name}" vào clipboard. Nhấn Ctrl+V trong khung đăng bài Facebook.`,
    statusMovedNext: (slug: string) =>
      `Đã sao chép bài mới và mở nhóm "${slug}".`,
    statusAllFinished:
      "Đã đi hết toàn bộ danh sách nhóm trong lượt đăng này!",
  },
  groups: {
    title: "Danh sách nhóm Facebook",
    description:
      "Chỉ cần dán danh sách link nhóm (mỗi dòng 1 link) để lưu và bấm mở chuyển nhóm nhanh chóng.",
    pasteLabel: "Dán danh sách link nhóm Facebook",
    pastePlaceholder:
      "https://www.facebook.com/groups/tuyendungkcndaian\nhttps://www.facebook.com/groups/tuyendungsumidenso\nhttps://www.facebook.com/groups/tuyendungdelihaiphong",
    pasteHint:
      "Mỗi dòng 1 đường dẫn https://www.facebook.com/groups/... (có dòng trống xen kẽ vẫn nhận bình thường, tự động lọc bỏ link trùng).",
    importButton: "Lưu vào danh sách nhóm",
    listTitle: (count: number) => `Danh sách nhóm đã lưu (${count} nhóm)`,
    clearAllButton: "Xóa toàn bộ danh sách",
    confirmClearAll:
      "Bạn có chắc muốn xóa toàn bộ danh sách nhóm hiện tại?",
    emptyList: "Chưa có nhóm nào. Hãy dán danh sách link ở ô phía trên.",
    openLinkButton: "Mở nhóm ↗",
    deleteRowButton: "Xóa",
    statusImported: (inserted: number, duplicates: number, invalid: number) =>
      `Đã thêm ${inserted} nhóm mới${duplicates > 0 ? `, bỏ qua ${duplicates} link trùng` : ""}${invalid > 0 ? `, ${invalid} dòng không phải link nhóm FB` : ""}.`,
  },
  prompts: {
    title: "Prompt & Thư viện từ cần tránh",
    description:
      "Tùy chỉnh câu lệnh Prompt riêng cho tài khoản của bạn (mặc định đã cấu hình H1 + Đậm cho Hook, gạch đầu dòng + in đậm số tiền cho Body, in đậm SĐT cho CTA).",
    editorTitle: "Nội dung Prompt cá nhân",
    placeholdersHint:
      "Biến bắt buộc: {n}, {text}. Biến tùy chọn: {part}, {level_rule}, {part_rule} (tự nạp đúng quy tắc định dạng của riêng từng phần Hook / Body / CTA).",
    lockedRulesLabel: "Quy tắc cố định luôn tự động đính kèm:",
    saveButton: "Lưu Prompt",
    resetDefaultButton: "Khôi phục mặc định",
    statusSaved: "Đã lưu Prompt riêng cho tài khoản của bạn.",
    statusReset: "Đã khôi phục Prompt về nội dung mặc định ban đầu.",
    wordLibraryTitle: "Thư viện từ cần tránh (tự động thay thế sau khi AI tạo xong)",
    wordLibraryDesc:
      "Chia 2 cột Chữ gốc và Chữ thay thế. Hệ thống chạy thuật toán thay thế trực tiếp 100% trên mọi biến thể sau khi AI tạo xong (không bị AI bỏ sót, tự giữ đúng chữ HOA/thường).",
    originalCol: "Chữ gốc",
    replacementCol: "Chữ thay thế",
    actionsCol: "Thao tác",
    originalPlaceholder: "Ví dụ: Thưởng",
    replacementPlaceholder: "Ví dụ: T.h.ư.ở.n.g hoặc Th.ưởng",
    autoDotButton: "Tự thêm dấu (.)",
    autoDotShortButton: "Thêm (.)",
    autoDotTitle: "Tự động chèn dấu chấm (.) vào giữa các ký tự",
    addWordButton: "Thêm từ",
    saveWordButton: "Lưu",
    deleteWordButton: "Xóa",
    emptyWords:
      "Chưa có từ thay thế nào. Ví dụ: Thu nhập → T.h.u N.h.ậ.p",
  },
  settings: {
    title: "Cài đặt hệ thống AI (Admin)",
    description:
      "Cài đặt cố định nhà cung cấp AI và model chung cho toàn team. Để cấp khóa API riêng kiểm soát chi phí từng nhân viên, vào mục Thành viên.",
    providerLabel: "1. Nhà cung cấp AI chung",
    providerGoogle: "Google (Gemini API)",
    providerOpenRouter: "OpenRouter",
    apiKeyLabel:
      "2. Khóa API của Admin (dùng tải danh sách model & khi Admin tạo bài)",
    apiKeyPlaceholder: "Dán khóa API mới của Admin tại đây...",
    apiKeySavedBadge: (preview: string) =>
      `Đã lưu an toàn khóa API: ${preview} (chỉ dán khóa mới nếu muốn thay đổi)`,
    apiKeyMissingBadge: "Chưa lưu khóa API cho nhà cung cấp này",
    showKey: "Hiện khóa",
    hideKey: "Ẩn khóa",
    saveConnectKeyButton: "Lưu khóa API & Kết nối",
    connectingKey: "Đang kết nối & tải model...",
    connectedSuccess: (count: number) =>
      `Mã API kết nối thành công! Đã tải đầy đủ ${count} model khả dụng.`,
    modelSectionLabel: "3. Model AI cố định cho toàn team",
    modelSearchPlaceholder:
      "Tìm nhanh model (ví dụ: flash, pro, claude, deepseek, free)...",
    modelListLabel: (shown: number, total: number) =>
      `Chọn từ danh sách (${shown}/${total} model)`,
    modelSelectPlaceholder: "-- Chọn model từ danh sách --",
    modelManualLabel: "Tên model đang áp dụng",
    workloadSectionLabel: "4. Cấu hình tạo bài & giới hạn mặc định",
    variantCountLabel: "Số biến thể mặc định mỗi phần (1–5)",
    dailyLimitLabel: "Số bài dự kiến mỗi ngày (để trống = Không giới hạn)",
    dailyLimitPlaceholder: "Không giới hạn",
    dailyLimitHint:
      "Mặc định là Không giới hạn — người thực hiện tự quyết định số bài muốn đăng. Nếu muốn gợi ý sẵn con số, bạn có thể điền vào đây sau.",
    newPasswordLabel: "Đổi mật khẩu Admin (để trống nếu giữ nguyên)",
    newPasswordPlaceholder: "Tối thiểu 8 ký tự...",
    saveSettingsButton: "Lưu cài đặt hệ thống",
    statusSaved: "Đã lưu cài đặt hệ thống cho toàn team.",
  },
} as const;
