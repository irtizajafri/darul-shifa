import { Routes, Route, Navigate } from 'react-router-dom';
import PermissionGuard from '../components/auth/PermissionGuard';
import MainDashboard from '../pages/dashboard/MainDashboard';
import EmployeeModuleDashboard from '../pages/dashboard/EmployeeModuleDashboard';
import InventoryModuleDashboard from '../pages/dashboard/InventoryModuleDashboard';
import ClinicModuleDashboard from '../pages/dashboard/ClinicModuleDashboard';
import LabModuleDashboard from '../pages/dashboard/LabModuleDashboard';
import PharmacyModuleDashboard from '../pages/dashboard/PharmacyModuleDashboard';
import PharmacyGD from '../pages/pharmacy/PharmacyGD';
import PharmacyGIN from '../pages/pharmacy/PharmacyGIN';
import PharmacyReports from '../pages/pharmacy/PharmacyReports';
import PharmacyMRN from '../pages/pharmacy/PharmacyMRN';
import LabCategories from '../pages/lab/LabCategories';
import LabTests from '../pages/lab/LabTests';
import LabParameters from '../pages/lab/LabParameters';
import LabResultEntry from '../pages/lab/LabResultEntry';
import LabReports from '../pages/lab/LabReports';
import AccountsModuleDashboard from '../pages/dashboard/AccountsModuleDashboard';
import AccountsCanvas from '../pages/canvas/AccountsCanvas';
import AccountsParameters from '../pages/accounts/parameters/AccountsParameters';
import MainGL from '../pages/accounts/parameters/MainGL';
import SubGL from '../pages/accounts/parameters/SubGL';
import MainAccount from '../pages/accounts/parameters/MainAccount';
import SubAccount from '../pages/accounts/parameters/SubAccount';
import ListAttachments from '../pages/accounts/parameters/ListAttachments';
import BankAccounts from '../pages/accounts/parameters/BankAccounts';
import ChequeSerial from '../pages/accounts/parameters/ChequeSerial';
import IncomeCategory from '../pages/accounts/parameters/IncomeCategory';
import AccountsTransactions from '../pages/accounts/transactions/AccountsTransactions';
import VoucherExpense from '../pages/accounts/transactions/VoucherExpense';
import VoucherExpenseForm from '../pages/accounts/transactions/VoucherExpenseForm';
import VoucherIncome from '../pages/accounts/transactions/VoucherIncome';
import VoucherIncomeForm from '../pages/accounts/transactions/VoucherIncomeForm';
import DraftExpenses from '../pages/accounts/transactions/DraftExpenses';
import BankDeposit from '../pages/accounts/transactions/BankDeposit';
import BankDepositAdj from '../pages/accounts/transactions/BankDepositAdj';
import BankStatementUpload from '../pages/accounts/transactions/BankStatementUpload';
import BankStatementPdfs from '../pages/accounts/bankRecon/BankStatementPdfs';
import ChequePresentation from '../pages/accounts/transactions/ChequePresentation';
import AccountsReports from '../pages/accounts/reports/AccountsReports';
import AccountsInquiryDashboard from '../pages/accounts/inquiries/AccountsInquiryDashboard';
import VoucherReprint from '../pages/accounts/reports/VoucherReprint';
import VoucherSummary from '../pages/accounts/reports/VoucherSummary';
import VoucherSummaryMatrix from '../pages/accounts/reports/VoucherSummaryMatrix';
import IncomeSummaryMatrix from '../pages/accounts/reports/IncomeSummaryMatrix';
import GLBalanceReport from '../pages/accounts/reports/GLBalanceReport';
import ConsultantPaymentHistory from '../pages/accounts/reports/ConsultantPaymentHistory';
import SupplierPaymentHistory from '../pages/accounts/reports/SupplierPaymentHistory';
import UnpresentedChequeList from '../pages/accounts/reports/UnpresentedChequeList';
import UnpresentedChequeFilter from '../pages/accounts/reports/UnpresentedChequeFilter';
import ChequeWiseVoucherSummary from '../pages/accounts/reports/ChequeWiseVoucherSummary';
import AccountsReportView from '../pages/accounts/reports/AccountsReportView';
import CashFlowStatement from '../pages/accounts/reports/CashFlowStatement';
import CashInHandStatement from '../pages/accounts/reports/CashInHandStatement';
import IncomeExpenseSummary from '../pages/accounts/reports/IncomeExpenseSummary';
import RefundStatement from '../pages/accounts/reports/RefundStatement';
import BankBook from '../pages/accounts/bankRecon/BankBook';
import BankReconciliation from '../pages/accounts/bankRecon/BankReconciliation';
import BankReconciliationStatement from '../pages/accounts/bankRecon/BankReconciliationStatement';
import BankBalanceStatement from '../pages/accounts/bankRecon/BankBalanceStatement';
import GeneralOPD from '../pages/clinic/GeneralOPD';
import ConsultantOPD from '../pages/clinic/ConsultantOPD';
import EmergencyOPD from '../pages/clinic/EmergencyOPD';
import AmbulanceSlip from '../pages/clinic/AmbulanceSlip';
import Antenatal from '../pages/clinic/Antenatal';
import ClinicDepartmentPage from '../pages/clinic/parameters/ClinicDepartmentPage';
import ClinicSubDepartmentPage from '../pages/clinic/parameters/ClinicSubDepartmentPage';
import ClinicStaffCategoryPage from '../pages/clinic/parameters/ClinicStaffCategoryPage';
import ClinicPharmacyStorePage from '../pages/clinic/parameters/ClinicPharmacyStorePage';
import ClinicDoctorPage from '../pages/clinic/parameters/ClinicDoctorPage';
import ClinicSurgeryTypePage from '../pages/clinic/parameters/ClinicSurgeryTypePage';
import ClinicSymptomPage from '../pages/clinic/parameters/ClinicSymptomPage';
import ClinicDiseasePage from '../pages/clinic/parameters/ClinicDiseasePage';
import Admission from '../pages/clinic/Admission';
import ClinicRoomCategoryPage from '../pages/clinic/parameters/ClinicRoomCategoryPage';
import ClinicBedPage from '../pages/clinic/parameters/ClinicBedPage';
import ClinicBillHeadListPage from '../pages/clinic/parameters/ClinicBillHeadListPage';
import DeathCertificatePage from '../pages/clinic/parameters/DeathCertificatePage';
import FullSlipEdit from '../pages/clinic/parameters/FullSlipEdit';
import ClinicBillHeadFormPage from '../pages/clinic/parameters/ClinicBillHeadFormPage';
import ClinicPanelCompanyListPage from '../pages/clinic/panels/ClinicPanelCompanyListPage';
import ClinicPanelCompanyFormPage from '../pages/clinic/panels/ClinicPanelCompanyFormPage';
import ClinicPanelEmployeeListPage from '../pages/clinic/panels/ClinicPanelEmployeeListPage';
import ClinicPanelEmployeeFormPage from '../pages/clinic/panels/ClinicPanelEmployeeFormPage';
import ClinicPanelBillHeadListPage from '../pages/clinic/parameters/ClinicPanelBillHeadListPage';
import BillComparisonReport from '../pages/clinic/panels/BillComparisonReport';
import BillComparisonFilter from '../pages/clinic/panels/BillComparisonFilter';
import PanelBillingDetailFilter from '../pages/clinic/panels/PanelBillingDetailFilter';
import PanelChequesFilter from '../pages/clinic/panels/PanelChequesFilter';
import PanelChequePostingFilter from '../pages/clinic/panels/PanelChequePostingFilter';
import MedicineReportFilter from '../pages/clinic/panels/MedicineReportFilter';
import OpdAdmitReportFilter from '../pages/clinic/panels/OpdAdmitReportFilter';
import DoctorWiseStatementFilter from '../pages/clinic/panels/DoctorWiseStatementFilter';
import PanelBillingDetailReport from '../pages/clinic/panels/PanelBillingDetailReport';
import PanelBilling from '../pages/clinic/panels/PanelBilling';
import PanelLabBilling from '../pages/clinic/panels/lab-billing/PanelLabBilling';
import PanelLabParameters from '../pages/clinic/panels/lab-billing/PanelLabParameters';
import PanelChequeReceived from '../pages/clinic/panels/PanelChequeReceived';
import PanelChequesReport from '../pages/clinic/panels/PanelChequesReport';
import PanelChequePostingReport from '../pages/clinic/panels/PanelChequePostingReport';
import MedicineReport from '../pages/clinic/panels/MedicineReport';
import MedicineIssuanceTransaction from '../pages/clinic/panels/MedicineIssuanceTransaction';
import MedicineIssuanceFilter from '../pages/clinic/panels/MedicineIssuanceFilter';
import OpdAdmitReport from '../pages/clinic/panels/OpdAdmitReport';
import PanelOpdFileReopen from '../pages/clinic/panels/PanelOpdFileReopen';
import PanelSlipTransfer from '../pages/clinic/panels/PanelSlipTransfer';
import OpdStatusHistoryFilter from '../pages/clinic/panels/OpdStatusHistoryFilter';
import OpdStatusHistoryReport from '../pages/clinic/panels/OpdStatusHistoryReport';
import DoctorWiseStatement from '../pages/clinic/panels/DoctorWiseStatement';
import UpdateRatesPage from '../pages/clinic/parameters/UpdateRatesPage';
import PatientsListFilter from '../pages/clinic/reports/PatientsListFilter';
import PatientsListReport from '../pages/clinic/reports/PatientsListReport';
import DeathCertificateFilter from '../pages/clinic/reports/DeathCertificateFilter';
import DeathCertificateReport from '../pages/clinic/reports/DeathCertificateReport';
import DischargeCertificateFilter from '../pages/clinic/reports/DischargeCertificateFilter';
import DischargeCertificateReport from '../pages/clinic/reports/DischargeCertificateReport';
import AntenatalReportFilter from '../pages/clinic/reports/AntenatalReportFilter';
import AntenatalReport from '../pages/clinic/reports/AntenatalReport';
import ReprintFilter from '../pages/clinic/reports/ReprintFilter';
import FormReprint from '../pages/clinic/reports/FormReprint';
import PanelReprint from '../pages/clinic/panels/PanelReprint';
import ConsultantWiseFilter from '../pages/clinic/reports/ConsultantWiseFilter';
import ConsultantWiseReport from '../pages/clinic/reports/ConsultantWiseReport';
import DepartmentDoctorPerformanceFilter from '../pages/clinic/reports/DepartmentDoctorPerformanceFilter';
import DepartmentDoctorPerformanceReport from '../pages/clinic/reports/DepartmentDoctorPerformanceReport';
import AdmissionWiseFilter from '../pages/clinic/reports/AdmissionWiseFilter';
import AdmissionWiseReport from '../pages/clinic/reports/AdmissionWiseReport';
import OtRegisterFilter from '../pages/clinic/reports/OtRegisterFilter';
import OtRegisterReport from '../pages/clinic/reports/OtRegisterReport';
import BirthCertificateFilter from '../pages/clinic/reports/BirthCertificateFilter';
import BirthCertificateReport from '../pages/clinic/reports/BirthCertificateReport';
import AppointmentFilter from '../pages/clinic/reports/AppointmentFilter';
import AppointmentReport from '../pages/clinic/reports/AppointmentReport';
import DepartmentPatientsFilter from '../pages/clinic/reports/DepartmentPatientsFilter';
import DepartmentPatientsReport from '../pages/clinic/reports/DepartmentPatientsReport';
import UserDateSummaryFilter from '../pages/clinic/reports/UserDateSummaryFilter';
import UserDateSummaryReport from '../pages/clinic/reports/UserDateSummaryReport';
import HandoverReportFilter from '../pages/clinic/reports/HandoverReportFilter';
import HandoverReport from '../pages/clinic/reports/HandoverReport';
import ConsultantStatementFilter from '../pages/clinic/reports/ConsultantStatementFilter';
import ConsultantStatementReport from '../pages/clinic/reports/ConsultantStatementReport';
import ConsultantRates from '../pages/clinic/reports/ConsultantRates';
import RevenueDashboard from '../pages/clinic/inquiries/RevenueDashboard';
import ReceiveBalanceSlip from '../pages/clinic/ReceiveBalanceSlip';
import CancelSlip from '../pages/clinic/CancelSlip';
import SlipRefund from '../pages/clinic/SlipRefund';
import SlipAdjustment from '../pages/clinic/SlipAdjustment';
import ReceivingAgainstAdmission from '../pages/clinic/ReceivingAgainstAdmission';
import CashPendingTransaction from '../pages/clinic/CashPendingTransaction';
import CreditPendingTransaction from '../pages/clinic/CreditPendingTransaction';
import DiscountRefundAdmission from '../pages/clinic/DiscountRefundAdmission';
import Appointment from '../pages/clinic/Appointment';
import OtRegister from '../pages/clinic/OtRegister';
import Handover from '../pages/clinic/Handover';
import ReceptionAssets from '../pages/clinic/ReceptionAssets';
import BirthCertificate from '../pages/clinic/BirthCertificate';
import AdmissionAdjustment from '../pages/clinic/AdmissionAdjustment';
import AdmissionStatusChange from '../pages/clinic/AdmissionStatusChange';
import AdmissionStatusChangeReport from '../pages/clinic/reports/AdmissionStatusChangeReport';
import MedicineListReport from '../pages/clinic/reports/MedicineListReport';
import MedicineListFilter from '../pages/clinic/reports/MedicineListFilter';
import AdmissionStatusChangeHistoryReport from '../pages/clinic/reports/AdmissionStatusChangeHistoryReport';
import AdmissionStatusChangeFilter from '../pages/clinic/reports/AdmissionStatusChangeFilter';
import AdmissionStatusChangeHistoryFilter from '../pages/clinic/reports/AdmissionStatusChangeHistoryFilter';
import WardWiseBillFilter from '../pages/clinic/reports/WardWiseBillFilter';
import WardWiseBillReport from '../pages/clinic/reports/WardWiseBillReport';
import StatementOfSurgeryFilter from '../pages/clinic/reports/StatementOfSurgeryFilter';
import StatementOfSurgeryReport from '../pages/clinic/reports/StatementOfSurgeryReport';
import StatusWiseAdmissionFilter from '../pages/clinic/reports/StatusWiseAdmissionFilter';
import StatusWiseAdmissionReport from '../pages/clinic/reports/StatusWiseAdmissionReport';
import AdmissionDistributionFilter from '../pages/clinic/reports/AdmissionDistributionFilter';
import AdmissionDistributionReport from '../pages/clinic/reports/AdmissionDistributionReport';
import WardWisePaymentDistributionFilter from '../pages/clinic/reports/WardWisePaymentDistributionFilter';
import WardWisePaymentDistributionReport from '../pages/clinic/reports/WardWisePaymentDistributionReport';
import DepartmentMonthlyComparisonFilter from '../pages/clinic/reports/DepartmentMonthlyComparisonFilter';
import DepartmentMonthlyComparisonReport from '../pages/clinic/reports/DepartmentMonthlyComparisonReport';
import CancelRefundHistoryFilter from '../pages/clinic/reports/CancelRefundHistoryFilter';
import CancelRefundHistoryReport from '../pages/clinic/reports/CancelRefundHistoryReport';
import DoctorScheduleFilter from '../pages/clinic/reports/DoctorScheduleFilter';
import DoctorScheduleReport from '../pages/clinic/reports/DoctorScheduleReport';
import GeneralPaymentFilter from '../pages/clinic/reports/GeneralPaymentFilter';
import GeneralPaymentReport from '../pages/clinic/reports/GeneralPaymentReport';
import CashPendingReportFilter from '../pages/clinic/reports/CashPendingReportFilter';
import CashPendingReport from '../pages/clinic/reports/CashPendingReport';
import CreditPendingReportFilter from '../pages/clinic/reports/CreditPendingReportFilter';
import CreditPendingReport from '../pages/clinic/reports/CreditPendingReport';
import BedShifting from '../pages/clinic/BedShifting';
import BedStatus from '../pages/clinic/BedStatus';
import PendingFiles from '../pages/clinic/PendingFiles';
import ClinicDocumentTypePage from '../pages/clinic/parameters/ClinicDocumentTypePage';
import UploadPatientDocument from '../pages/clinic/UploadPatientDocument';
import SurgeryInformation from '../pages/clinic/SurgeryInformation';
import PatientDocumentsReport from '../pages/clinic/inquiries/PatientDocumentsReport';
import PatientSearchFilter from '../pages/clinic/inquiries/PatientSearchFilter';
import PatientSearchReport from '../pages/clinic/inquiries/PatientSearchReport';
import ClinicDischargeTypePage from '../pages/clinic/parameters/ClinicDischargeTypePage';
import ClinicShiftPage from '../pages/clinic/parameters/ClinicShiftPage';
import ClinicCreditCardConfigPage from '../pages/clinic/parameters/ClinicCreditCardConfigPage';
import ProvisionalBill from '../pages/clinic/ProvisionalBill';
import DischargeRefund from '../pages/clinic/DischargeRefund';
import SlipTransfer from '../pages/clinic/SlipTransfer';
import EmployeeList from '../pages/employees/EmployeeList';
import AddEmployee from '../pages/employees/AddEmployee';
import EmployeeDetail from '../pages/employees/EmployeeDetail';
import AttendanceList from '../pages/attendance/AttendanceList';
import TempAttendanceApi from '../pages/attendance/TempAttendanceApi';
import GatePass from '../pages/gatepass/GatePass';
import ShortLeave from '../pages/shortleave/ShortLeave';
import AdvanceLoan from '../pages/advance/AdvanceLoan';
import Reports from '../pages/reports/Reports';
import ComingSoon from '../pages/ComingSoon';
import MasterSetup from '../pages/inventory/MasterSetup';
import PurchaseOrder from '../pages/inventory/PurchaseOrder';
import GoodsReceipt from '../pages/inventory/GoodsReceipt';
import GoodsIssue from '../pages/inventory/GoodsIssue';
import GinTransfer from '../pages/inventory/GinTransfer';
import GoodsDiscard from '../pages/inventory/GoodsDiscard';
import GoodsReturn from '../pages/inventory/GoodsReturn';
import SalesInvoice from '../pages/inventory/SalesInvoice';
import InventoryReports from '../pages/inventory/InventoryReports';
import Maintenance from '../pages/inventory/Maintenance';
import AssetShifting from '../pages/inventory/AssetShifting';
import FuelManagement from '../pages/fuel/FuelManagement';
import UtilitiesBillDashboard from '../pages/utilities/UtilitiesBillDashboard';
import UserManagement from '../pages/admin/UserManagement';
import MonthStatus from '../pages/clinic/MonthStatus';
import ConnectedDevices from '../pages/admin/ConnectedDevices';
import ReservedNumbers from '../pages/admin/ReservedNumbers';
import LeaveEncashment from '../pages/leave-encashment/LeaveEncashment';

// The Super Admin's own pages — open to the Super Admin, or to a user given
// that Admin option in User Management (owner, 2026-12-16; ADMIN_POWERS in
// utils/permissions.js). hasPermission reads permissions.admin[power].
function AdminRoute({ power, children }) {
  return <PermissionGuard module="admin" subModule={power}>{children}</PermissionGuard>;
}

// This is the app's real page-route table — moved out of AppRoutes.jsx so it
// can be mounted once per open tab (see TabsContainer.jsx), each inside its
// own isolated <MemoryRouter>. Every path here is the exact same relative
// string it always was; nesting these fresh under a tab-local <Routes> with
// no wrapping parent route resolves them identically to how they resolved
// under AppRoutes.jsx's old single shared "/" parent route.
export default function ProtectedRoutes() {
  return (
    <Routes>
      <Route index element={<Navigate to="/dashboard" replace />} />
      <Route path="dashboard" element={<MainDashboard />} />

      <Route path="admin/users" element={<AdminRoute power="user-management"><UserManagement /></AdminRoute>} />
      <Route path="admin/devices" element={<AdminRoute power="connected-pcs"><ConnectedDevices /></AdminRoute>} />
      <Route path="admin/reserved-numbers" element={<AdminRoute power="reserved-numbers"><ReservedNumbers /></AdminRoute>} />

      <Route path="employee-module" element={<PermissionGuard module="employee"><EmployeeModuleDashboard /></PermissionGuard>} />
      <Route path="employees" element={<PermissionGuard module="employee" subModule="employee-database"><EmployeeList /></PermissionGuard>} />
      <Route path="employees/add" element={<PermissionGuard module="employee" subModule="employee-database"><AddEmployee /></PermissionGuard>} />
      <Route path="employees/:id" element={<PermissionGuard module="employee" subModule="employee-database"><EmployeeDetail /></PermissionGuard>} />
      <Route path="employees/:id/edit" element={<PermissionGuard module="employee" subModule="employee-database"><AddEmployee edit /></PermissionGuard>} />
      <Route path="attendance" element={<PermissionGuard module="employee" subModule="attendance"><AttendanceList /></PermissionGuard>} />
      <Route path="attendance-temp" element={<PermissionGuard module="employee" subModule="attendance"><TempAttendanceApi /></PermissionGuard>} />
      <Route path="gatepass" element={<PermissionGuard module="employee" subModule="gatepass"><GatePass /></PermissionGuard>} />
      <Route path="shortleave" element={<PermissionGuard module="employee" subModule="shortleave"><ShortLeave /></PermissionGuard>} />
      <Route path="advance" element={<PermissionGuard module="employee" subModule="advance"><AdvanceLoan /></PermissionGuard>} />
      <Route path="reports" element={<PermissionGuard module="employee" subModule="reports"><Reports /></PermissionGuard>} />
      <Route path="leave-encashment" element={<PermissionGuard module="employee" subModule="leave-encashment"><LeaveEncashment /></PermissionGuard>} />

      <Route path="inventory-module" element={<PermissionGuard module="inventory"><InventoryModuleDashboard /></PermissionGuard>} />
      <Route path="inventory/master-setup" element={<PermissionGuard module="inventory" subModule="master-setup"><MasterSetup /></PermissionGuard>} />
      <Route path="inventory/po" element={<PermissionGuard module="inventory" subModule="po"><PurchaseOrder /></PermissionGuard>} />
      <Route path="inventory/grn" element={<PermissionGuard module="inventory" subModule="grn"><GoodsReceipt /></PermissionGuard>} />
      <Route path="inventory/gin" element={<PermissionGuard module="inventory" subModules={['gd', 'gin', 'pharmacy']}><GoodsIssue /></PermissionGuard>} />
      <Route path="inventory/gin-transfer" element={<PermissionGuard module="inventory" subModule="gin" tab="transfer"><GinTransfer /></PermissionGuard>} />
      <Route path="inventory/sales-invoice" element={<PermissionGuard module="inventory" subModule="sales-invoice"><SalesInvoice /></PermissionGuard>} />
      <Route path="inventory/gdn" element={<PermissionGuard module="inventory" subModule="gdn"><GoodsDiscard /></PermissionGuard>} />
      <Route path="inventory/mrn" element={<PermissionGuard module="inventory" subModule="mrn"><GoodsReturn /></PermissionGuard>} />
      <Route path="inventory/maintenance" element={<PermissionGuard module="inventory" subModule="maintenance"><Maintenance /></PermissionGuard>} />
      <Route path="inventory/asset-shifting" element={<PermissionGuard module="inventory" subModule="asset-shifting"><AssetShifting /></PermissionGuard>} />
      <Route path="inventory/reports" element={<PermissionGuard module="inventory" subModule="inventory-reports"><InventoryReports /></PermissionGuard>} />
      <Route path="inventory/fuel" element={<PermissionGuard module="inventory" subModule="fuel"><FuelManagement /></PermissionGuard>} />
      <Route path="inventory/utilities-bill" element={<PermissionGuard module="inventory" subModule="utilities-bill"><UtilitiesBillDashboard /></PermissionGuard>} />

      <Route path="accounts-module" element={<PermissionGuard module="accounts"><AccountsModuleDashboard /></PermissionGuard>} />
      {/* Canvas ek layout route hai — AccountsCanvas hamesha mount rehta hai
          (<Outlet/> ke sath), aur neeche wale child routes match hote hi
          unka page Outlet ke andar (slide-in panel) render ho jata hai. Yeh
          isi outer <Routes> ka hissa hai — koi doosra <Router> nest nahi kiya
          gaya (React Router "<Router> inside <Router>" par crash karta hai),
          isliye asal AccountsParameters/AccountsTransactions/etc. components
          bilkul normal route ki tarah hi kaam karte hain (useParams,
          useNavigate sab real hain). */}
      <Route path="canvas" element={<PermissionGuard module="accounts" subModule="canvas"><AccountsCanvas /></PermissionGuard>}>
        <Route path="accounts/:entityType/parameters" element={<PermissionGuard module="accounts" subModule="parameters"><AccountsParameters /></PermissionGuard>} />
        <Route path="accounts/:entityType/parameters/main-gl" element={<PermissionGuard module="accounts" subModule="parameters" tab="main-gl"><MainGL /></PermissionGuard>} />
        <Route path="accounts/:entityType/parameters/sub-gl" element={<PermissionGuard module="accounts" subModule="parameters" tab="sub-gl"><SubGL /></PermissionGuard>} />
        <Route path="accounts/:entityType/parameters/main-account" element={<PermissionGuard module="accounts" subModule="parameters" tab="main-account"><MainAccount /></PermissionGuard>} />
        <Route path="accounts/:entityType/parameters/sub-account" element={<PermissionGuard module="accounts" subModule="parameters" tab="sub-account"><SubAccount /></PermissionGuard>} />
        <Route path="accounts/:entityType/parameters/list-attachments" element={<PermissionGuard module="accounts" subModule="parameters" tab="list-attachments"><ListAttachments /></PermissionGuard>} />
        <Route path="accounts/:entityType/parameters/bank-accounts" element={<PermissionGuard module="accounts" subModule="parameters" tab="bank-accounts"><BankAccounts /></PermissionGuard>} />
        <Route path="accounts/:entityType/parameters/cheque-serial" element={<PermissionGuard module="accounts" subModule="parameters" tab="cheque-serial"><ChequeSerial /></PermissionGuard>} />
        <Route path="accounts/:entityType/parameters/income-category" element={<PermissionGuard module="accounts" subModule="parameters" tab="income-category"><IncomeCategory /></PermissionGuard>} />

        <Route path="accounts/:entityType/transactions" element={<PermissionGuard module="accounts" subModule="transactions"><AccountsTransactions /></PermissionGuard>} />
        <Route path="accounts/:entityType/transactions/voucher-expense" element={<PermissionGuard module="accounts" subModule="transactions" tab="voucher-expense"><VoucherExpense /></PermissionGuard>} />
        <Route path="accounts/:entityType/transactions/voucher-expense/form" element={<PermissionGuard module="accounts" subModule="transactions" tab="voucher-expense"><VoucherExpenseForm /></PermissionGuard>} />
        <Route path="accounts/:entityType/transactions/expense-drafts" element={<PermissionGuard module="accounts" subModule="transactions" tab="voucher-expense"><DraftExpenses /></PermissionGuard>} />
        <Route path="accounts/:entityType/transactions/voucher-income" element={<PermissionGuard module="accounts" subModule="transactions" tab="voucher-income"><VoucherIncome /></PermissionGuard>} />
        <Route path="accounts/:entityType/transactions/voucher-income/form" element={<PermissionGuard module="accounts" subModule="transactions" tab="voucher-income"><VoucherIncomeForm /></PermissionGuard>} />
        <Route path="accounts/:entityType/transactions/bank-deposit" element={<PermissionGuard module="accounts" subModule="transactions" tab="bank-deposit"><BankDeposit /></PermissionGuard>} />
        <Route path="accounts/:entityType/transactions/deposit-adjustment" element={<PermissionGuard module="accounts" subModule="transactions" tab="deposit-adjustment"><BankDepositAdj /></PermissionGuard>} />
        <Route path="accounts/:entityType/transactions/bank-statement" element={<PermissionGuard module="accounts" subModule="transactions" tab="bank-statement"><BankStatementUpload /></PermissionGuard>} />
        <Route path="accounts/:entityType/transactions/cheque-presentation" element={<PermissionGuard module="accounts" subModule="transactions" tab="cheque-printing"><ChequePresentation /></PermissionGuard>} />
        <Route path="accounts/:entityType/transactions/bank-book" element={<PermissionGuard module="accounts" subModule="transactions" tab="bank-statement"><BankBook /></PermissionGuard>} />
        <Route path="accounts/:entityType/transactions/bank-reconciliation" element={<PermissionGuard module="accounts" subModule="transactions" tab="bank-statement"><BankReconciliation /></PermissionGuard>} />
        <Route path="accounts/:entityType/transactions/statement-pdfs" element={<PermissionGuard module="accounts" subModule="transactions" tab="bank-statement"><BankStatementPdfs /></PermissionGuard>} />

        <Route path="accounts/:entityType/inquiry" element={<PermissionGuard module="accounts" subModule="inquiry"><AccountsInquiryDashboard /></PermissionGuard>} />

        <Route path="accounts/:entityType/reports" element={<PermissionGuard module="accounts" subModule="reports"><AccountsReports /></PermissionGuard>} />
        <Route path="accounts/:entityType/reports/voucher-reprint" element={<PermissionGuard module="accounts" subModule="reports"><VoucherReprint /></PermissionGuard>} />
        <Route path="accounts/:entityType/reports/voucher-summary" element={<PermissionGuard module="accounts" subModule="reports"><VoucherSummary /></PermissionGuard>} />
        <Route path="accounts/:entityType/reports/voucher-summary-matrix" element={<PermissionGuard module="accounts" subModule="reports"><VoucherSummaryMatrix /></PermissionGuard>} />
        <Route path="accounts/:entityType/reports/income-summary-matrix" element={<PermissionGuard module="accounts" subModule="reports"><IncomeSummaryMatrix /></PermissionGuard>} />
        <Route path="accounts/:entityType/reports/gl-balance-report" element={<PermissionGuard module="accounts" subModule="reports"><GLBalanceReport /></PermissionGuard>} />
        <Route path="accounts/:entityType/reports/consultant-payment-history" element={<PermissionGuard module="accounts" subModule="reports"><ConsultantPaymentHistory /></PermissionGuard>} />
        <Route path="accounts/:entityType/reports/supplier-payment-history" element={<PermissionGuard module="accounts" subModule="reports"><SupplierPaymentHistory /></PermissionGuard>} />
        <Route path="accounts/:entityType/reports/un-presented-cheque-list" element={<PermissionGuard module="accounts" subModule="reports"><UnpresentedChequeFilter /></PermissionGuard>} />
        <Route path="accounts/:entityType/reports/un-presented-cheque-list/view" element={<PermissionGuard module="accounts" subModule="reports"><UnpresentedChequeList /></PermissionGuard>} />
        <Route path="accounts/:entityType/reports/cheque-wise-voucher-summary" element={<PermissionGuard module="accounts" subModule="reports"><ChequeWiseVoucherSummary /></PermissionGuard>} />
        <Route path="accounts/:entityType/reports/cash-flow-statement" element={<PermissionGuard module="accounts" subModule="reports"><CashFlowStatement /></PermissionGuard>} />
        <Route path="accounts/:entityType/reports/cash-in-hand-statement" element={<PermissionGuard module="accounts" subModule="reports"><CashInHandStatement /></PermissionGuard>} />
        <Route path="accounts/:entityType/reports/income-expense-summary" element={<PermissionGuard module="accounts" subModule="reports"><IncomeExpenseSummary /></PermissionGuard>} />
        <Route path="accounts/:entityType/reports/slip-refund-statement" element={<PermissionGuard module="accounts" subModule="reports"><RefundStatement /></PermissionGuard>} />
        <Route path="accounts/:entityType/reports/bank-reconciliation-statement" element={<PermissionGuard module="accounts" subModule="reports"><BankReconciliationStatement /></PermissionGuard>} />
        <Route path="accounts/:entityType/reports/bank-balance-statement" element={<PermissionGuard module="accounts" subModule="reports"><BankBalanceStatement /></PermissionGuard>} />
        <Route path="accounts/:entityType/reports/:reportKey/view" element={<PermissionGuard module="accounts" subModule="reports"><AccountsReportView /></PermissionGuard>} />
        <Route path="accounts/:entityType/reports/*" element={<PermissionGuard module="accounts" subModule="reports"><ComingSoon /></PermissionGuard>} />
      </Route>
      <Route path="accounts/:entityType/parameters" element={<PermissionGuard module="accounts" subModule="parameters"><AccountsParameters /></PermissionGuard>} />
      <Route path="accounts/:entityType/parameters/main-gl" element={<PermissionGuard module="accounts" subModule="parameters" tab="main-gl"><MainGL /></PermissionGuard>} />
      <Route path="accounts/:entityType/parameters/sub-gl" element={<PermissionGuard module="accounts" subModule="parameters" tab="sub-gl"><SubGL /></PermissionGuard>} />
      <Route path="accounts/:entityType/parameters/main-account" element={<PermissionGuard module="accounts" subModule="parameters" tab="main-account"><MainAccount /></PermissionGuard>} />
      <Route path="accounts/:entityType/parameters/sub-account" element={<PermissionGuard module="accounts" subModule="parameters" tab="sub-account"><SubAccount /></PermissionGuard>} />
      <Route path="accounts/:entityType/parameters/list-attachments" element={<PermissionGuard module="accounts" subModule="parameters" tab="list-attachments"><ListAttachments /></PermissionGuard>} />
      <Route path="accounts/:entityType/parameters/bank-accounts" element={<PermissionGuard module="accounts" subModule="parameters" tab="bank-accounts"><BankAccounts /></PermissionGuard>} />
      <Route path="accounts/:entityType/parameters/cheque-serial" element={<PermissionGuard module="accounts" subModule="parameters" tab="cheque-serial"><ChequeSerial /></PermissionGuard>} />
      <Route path="accounts/:entityType/parameters/income-category" element={<PermissionGuard module="accounts" subModule="parameters" tab="income-category"><IncomeCategory /></PermissionGuard>} />

      <Route path="accounts/:entityType/transactions" element={<PermissionGuard module="accounts" subModule="transactions"><AccountsTransactions /></PermissionGuard>} />
      <Route path="accounts/:entityType/transactions/voucher-expense" element={<PermissionGuard module="accounts" subModule="transactions" tab="voucher-expense"><VoucherExpense /></PermissionGuard>} />
      <Route path="accounts/:entityType/transactions/voucher-expense/form" element={
        <PermissionGuard anyOf={[
          { module: 'accounts', subModule: 'transactions', tab: 'voucher-expense' },
          { module: 'clinic',   subModule: 'transactions',  tab: 'general-payment' },
        ]}><VoucherExpenseForm /></PermissionGuard>
      } />
      <Route path="accounts/:entityType/transactions/expense-drafts" element={<PermissionGuard module="accounts" subModule="transactions" tab="voucher-expense"><DraftExpenses /></PermissionGuard>} />
      <Route path="accounts/:entityType/transactions/voucher-income" element={<PermissionGuard module="accounts" subModule="transactions" tab="voucher-income"><VoucherIncome /></PermissionGuard>} />
      <Route path="accounts/:entityType/transactions/voucher-income/form" element={<PermissionGuard module="accounts" subModule="transactions" tab="voucher-income"><VoucherIncomeForm /></PermissionGuard>} />
      <Route path="accounts/:entityType/transactions/bank-deposit" element={<PermissionGuard module="accounts" subModule="transactions" tab="bank-deposit"><BankDeposit /></PermissionGuard>} />
      <Route path="accounts/:entityType/transactions/deposit-adjustment" element={<PermissionGuard module="accounts" subModule="transactions" tab="deposit-adjustment"><BankDepositAdj /></PermissionGuard>} />
      <Route path="accounts/:entityType/transactions/bank-statement" element={<PermissionGuard module="accounts" subModule="transactions" tab="bank-statement"><BankStatementUpload /></PermissionGuard>} />
      <Route path="accounts/:entityType/transactions/cheque-presentation" element={<PermissionGuard module="accounts" subModule="transactions" tab="cheque-printing"><ChequePresentation /></PermissionGuard>} />
      <Route path="accounts/:entityType/transactions/bank-book" element={<PermissionGuard module="accounts" subModule="transactions" tab="bank-statement"><BankBook /></PermissionGuard>} />
      <Route path="accounts/:entityType/transactions/bank-reconciliation" element={<PermissionGuard module="accounts" subModule="transactions" tab="bank-statement"><BankReconciliation /></PermissionGuard>} />
      <Route path="accounts/:entityType/transactions/statement-pdfs" element={<PermissionGuard module="accounts" subModule="transactions" tab="bank-statement"><BankStatementPdfs /></PermissionGuard>} />
      <Route path="accounts/:entityType/inquiry" element={<PermissionGuard module="accounts" subModule="inquiry"><AccountsInquiryDashboard /></PermissionGuard>} />
      <Route path="accounts/:entityType/reports" element={<PermissionGuard module="accounts" subModule="reports"><AccountsReports /></PermissionGuard>} />
      <Route path="accounts/:entityType/reports/voucher-reprint" element={<PermissionGuard module="accounts" subModule="reports"><VoucherReprint /></PermissionGuard>} />
      <Route path="accounts/:entityType/reports/voucher-summary" element={<PermissionGuard module="accounts" subModule="reports"><VoucherSummary /></PermissionGuard>} />
      <Route path="accounts/:entityType/reports/voucher-summary-matrix" element={<PermissionGuard module="accounts" subModule="reports"><VoucherSummaryMatrix /></PermissionGuard>} />
      <Route path="accounts/:entityType/reports/income-summary-matrix" element={<PermissionGuard module="accounts" subModule="reports"><IncomeSummaryMatrix /></PermissionGuard>} />
      <Route path="accounts/:entityType/reports/gl-balance-report" element={<PermissionGuard module="accounts" subModule="reports"><GLBalanceReport /></PermissionGuard>} />
      <Route path="accounts/:entityType/reports/consultant-payment-history" element={<PermissionGuard module="accounts" subModule="reports"><ConsultantPaymentHistory /></PermissionGuard>} />
      <Route path="accounts/:entityType/reports/supplier-payment-history" element={<PermissionGuard module="accounts" subModule="reports"><SupplierPaymentHistory /></PermissionGuard>} />
      <Route path="accounts/:entityType/reports/un-presented-cheque-list" element={<PermissionGuard module="accounts" subModule="reports"><UnpresentedChequeFilter /></PermissionGuard>} />
      <Route path="accounts/:entityType/reports/un-presented-cheque-list/view" element={<PermissionGuard module="accounts" subModule="reports"><UnpresentedChequeList /></PermissionGuard>} />
      <Route path="accounts/:entityType/reports/cheque-wise-voucher-summary" element={<PermissionGuard module="accounts" subModule="reports"><ChequeWiseVoucherSummary /></PermissionGuard>} />
      <Route path="accounts/:entityType/reports/cash-flow-statement" element={<PermissionGuard module="accounts" subModule="reports"><CashFlowStatement /></PermissionGuard>} />
      <Route path="accounts/:entityType/reports/cash-in-hand-statement" element={<PermissionGuard module="accounts" subModule="reports"><CashInHandStatement /></PermissionGuard>} />
      <Route path="accounts/:entityType/reports/income-expense-summary" element={<PermissionGuard module="accounts" subModule="reports"><IncomeExpenseSummary /></PermissionGuard>} />
      <Route path="accounts/:entityType/reports/slip-refund-statement" element={<PermissionGuard module="accounts" subModule="reports"><RefundStatement /></PermissionGuard>} />
      <Route path="accounts/:entityType/reports/bank-reconciliation-statement" element={<PermissionGuard module="accounts" subModule="reports"><BankReconciliationStatement /></PermissionGuard>} />
      <Route path="accounts/:entityType/reports/bank-balance-statement" element={<PermissionGuard module="accounts" subModule="reports"><BankBalanceStatement /></PermissionGuard>} />
      <Route path="accounts/:entityType/reports/:reportKey/view" element={<PermissionGuard module="accounts" subModule="reports"><AccountsReportView /></PermissionGuard>} />
      <Route path="accounts/:entityType/reports/*" element={<PermissionGuard module="accounts" subModule="reports"><ComingSoon /></PermissionGuard>} />

      {/* Laboratories */}
      <Route path="lab-module" element={<PermissionGuard module="lab"><LabModuleDashboard /></PermissionGuard>} />
      <Route path="pharmacy-module" element={<PermissionGuard module="pharmacy"><PharmacyModuleDashboard /></PermissionGuard>} />
      {/* Also opened from the card on Inventory → GIN, with Inventory's own permission for it. */}
      <Route path="pharmacy/gd" element={<PermissionGuard anyOf={[{ module: 'pharmacy', subModule: 'gd' }, { module: 'inventory', subModule: 'pharmacy', tab: 'gd' }]}><PharmacyGD /></PermissionGuard>} />
      <Route path="pharmacy/gin" element={<PermissionGuard anyOf={[{ module: 'pharmacy', subModule: 'gin' }, { module: 'inventory', subModule: 'pharmacy', tab: 'gin' }]}><PharmacyGIN /></PermissionGuard>} />
      <Route path="pharmacy/mrn" element={<PermissionGuard module="pharmacy" subModules={['mrn', 'mrn-verify']}><PharmacyMRN /></PermissionGuard>} />
      <Route path="pharmacy/reports" element={<PermissionGuard module="pharmacy" subModule="reports"><PharmacyReports /></PermissionGuard>} />
      <Route path="lab/result-entry" element={<PermissionGuard module="lab" subModule="result-entry"><LabResultEntry /></PermissionGuard>} />
      <Route path="lab/categories" element={<PermissionGuard module="lab" subModule="categories"><LabCategories /></PermissionGuard>} />
      <Route path="lab/tests" element={<PermissionGuard module="lab" subModule="tests"><LabTests /></PermissionGuard>} />
      <Route path="lab/parameters" element={<PermissionGuard module="lab" subModule="parameters"><LabParameters /></PermissionGuard>} />
      <Route path="lab/reports" element={<PermissionGuard module="lab" subModule="reports"><LabReports /></PermissionGuard>} />

      <Route path="clinic-module" element={<PermissionGuard module="clinic"><ClinicModuleDashboard /></PermissionGuard>} />
      {/* key = department: moving between these (one component) opens the screen afresh instead of keeping the last department's list and picked items (2026-11-27). */}
      <Route path="clinic/general-opd" element={<PermissionGuard module="clinic" subModule="general-opd"><GeneralOPD key="General OPD" departmentName="General OPD" /></PermissionGuard>} />
      <Route path="clinic/consultant-opd" element={<PermissionGuard module="clinic" subModule="general-opd"><ConsultantOPD /></PermissionGuard>} />
      <Route path="clinic/emergency-opd" element={<PermissionGuard module="clinic" subModule="general-opd"><EmergencyOPD /></PermissionGuard>} />
      <Route path="clinic/ambulance" element={<PermissionGuard module="clinic" subModule="general-opd"><AmbulanceSlip /></PermissionGuard>} />
      <Route path="clinic/dental" element={<PermissionGuard module="clinic" subModule="general-opd"><GeneralOPD key="Dental OPD" departmentName="Dental OPD" layout="subdept" /></PermissionGuard>} />
      <Route path="clinic/therapy" element={<PermissionGuard module="clinic" subModule="general-opd"><GeneralOPD key="Therapy" departmentName="Therapy" layout="subdept" /></PermissionGuard>} />
      <Route path="clinic/laboratory" element={<PermissionGuard module="clinic" subModule="general-opd"><GeneralOPD key="Laboratory" departmentName="Laboratory" layout="subdept" /></PermissionGuard>} />
      <Route path="clinic/ultrasound" element={<PermissionGuard module="clinic" subModule="general-opd"><GeneralOPD key="Ultra Sound, Echo & Color Doppler" departmentName="Ultra Sound, Echo & Color Doppler" layout="subdept" /></PermissionGuard>} />
      <Route path="clinic/radiology" element={<PermissionGuard module="clinic" subModule="general-opd"><GeneralOPD key="Radiology" departmentName="Radiology" layout="subdept" /></PermissionGuard>} />
      <Route path="clinic/blood-bank" element={<PermissionGuard module="clinic" subModule="general-opd"><GeneralOPD key="Blood Bank" departmentName="Blood Bank" layout="subdept" /></PermissionGuard>} />
      <Route path="clinic/miscellaneous" element={<PermissionGuard module="clinic" subModule="general-opd"><GeneralOPD key="Miscellaneous" departmentName="Miscellaneous" showDoctorColumn={false} /></PermissionGuard>} />
      <Route path="clinic/antenatal" element={<PermissionGuard module="clinic" subModule="antenatal"><Antenatal /></PermissionGuard>} />
      <Route path="clinic/admission" element={<PermissionGuard module="clinic" subModule="admission"><Admission /></PermissionGuard>} />
      <Route path="clinic/parameters/department" element={<PermissionGuard module="clinic" subModule="department"><ClinicDepartmentPage /></PermissionGuard>} />
      <Route path="clinic/parameters/sub-department" element={<PermissionGuard module="clinic" subModule="sub-department"><ClinicSubDepartmentPage /></PermissionGuard>} />
      <Route path="clinic/parameters/staff-category" element={<PermissionGuard module="clinic" subModule="staff-category"><ClinicStaffCategoryPage /></PermissionGuard>} />
      <Route path="clinic/parameters/pharmacy-stores" element={<PermissionGuard module="clinic" subModule="pharmacy-stores"><ClinicPharmacyStorePage /></PermissionGuard>} />
      <Route path="clinic/parameters/doctors" element={<PermissionGuard module="clinic" subModule="doctors"><ClinicDoctorPage /></PermissionGuard>} />
      <Route path="clinic/parameters/surgery-types" element={<PermissionGuard module="clinic" subModule="surgery-types"><ClinicSurgeryTypePage /></PermissionGuard>} />
      <Route path="clinic/parameters/symptoms" element={<PermissionGuard module="clinic" subModule="symptoms"><ClinicSymptomPage /></PermissionGuard>} />
      <Route path="clinic/parameters/diseases" element={<PermissionGuard module="clinic" subModule="diseases"><ClinicDiseasePage /></PermissionGuard>} />
      <Route path="clinic/parameters/room-category" element={<PermissionGuard module="clinic" subModule="room-category"><ClinicRoomCategoryPage /></PermissionGuard>} />
      <Route path="clinic/inquiries/bed" element={<PermissionGuard module="clinic" subModule="bed"><ClinicBedPage /></PermissionGuard>} />
      {/* Old address (Bed was under Parameters until 2026-11-13), kept for tabs already open. */}
      <Route path="clinic/parameters/bed" element={<PermissionGuard module="clinic" subModule="bed"><ClinicBedPage /></PermissionGuard>} />
      <Route path="clinic/parameters/bill-heads" element={<PermissionGuard module="clinic" subModule="bill-heads"><ClinicBillHeadListPage /></PermissionGuard>} />
      <Route path="clinic/parameters/death-certificate" element={<PermissionGuard module="clinic" subModule="death-certificate"><DeathCertificatePage /></PermissionGuard>} />
      <Route path="clinic/transactions/full-slip-edit" element={<AdminRoute power="full-slip-edit"><FullSlipEdit /></AdminRoute>} />
      <Route path="clinic/parameters/bill-heads/new" element={<PermissionGuard module="clinic" subModule="bill-heads"><ClinicBillHeadFormPage /></PermissionGuard>} />
      <Route path="clinic/parameters/bill-heads/:id" element={<PermissionGuard module="clinic" subModule="bill-heads"><ClinicBillHeadFormPage /></PermissionGuard>} />

      {/* ── Clinic Panels ── */}
      <Route path="clinic/panels/companies"     element={<PermissionGuard module="clinic" subModule="panels" tab="companies"><ClinicPanelCompanyListPage /></PermissionGuard>} />
      <Route path="clinic/panels/companies/new" element={<PermissionGuard module="clinic" subModule="panels" tab="companies"><ClinicPanelCompanyFormPage /></PermissionGuard>} />
      <Route path="clinic/panels/companies/:id" element={<PermissionGuard module="clinic" subModule="panels" tab="companies"><ClinicPanelCompanyFormPage /></PermissionGuard>} />
      <Route path="clinic/panels/employees"     element={<PermissionGuard module="clinic" subModule="panels" tab="employees"><ClinicPanelEmployeeListPage /></PermissionGuard>} />
      <Route path="clinic/panels/bill-heads"    element={<PermissionGuard module="clinic" subModule="panels" tab="bill-heads"><ClinicPanelBillHeadListPage /></PermissionGuard>} />
      <Route path="clinic/panels/update-rates"  element={<PermissionGuard module="clinic" subModule="panels" tab="update-rates"><UpdateRatesPage /></PermissionGuard>} />
      <Route path="clinic/panels/employees/new" element={<PermissionGuard module="clinic" subModule="panels" tab="employees"><ClinicPanelEmployeeFormPage /></PermissionGuard>} />
      <Route path="clinic/panels/employees/:id" element={<PermissionGuard module="clinic" subModule="panels" tab="employees"><ClinicPanelEmployeeFormPage /></PermissionGuard>} />
      <Route path="clinic/panels/bill-comparison"   element={<PermissionGuard module="clinic" subModule="panels" tab="bill-comparison"><BillComparisonFilter /></PermissionGuard>} />
      <Route path="clinic/panels/bill-comparison/view" element={<PermissionGuard module="clinic" subModule="panels"><BillComparisonReport /></PermissionGuard>} />
      <Route path="clinic/panels/billing-detail"    element={<PermissionGuard module="clinic" subModule="panels" tab="billing-detail"><PanelBillingDetailFilter /></PermissionGuard>} />
      <Route path="clinic/panels/billing-detail/view" element={<PermissionGuard module="clinic" subModule="panels"><PanelBillingDetailReport /></PermissionGuard>} />
      <Route path="clinic/panels/opd-bill" element={<PermissionGuard module="clinic" subModule="panels" tab="opd-bill"><ProvisionalBill opd /></PermissionGuard>} />
      <Route path="clinic/panels/distribution-opd" element={<PermissionGuard module="clinic" subModule="panels" tab="distribution-opd"><DischargeRefund opd /></PermissionGuard>} />
      <Route path="clinic/panels/distribution" element={<PermissionGuard module="clinic" subModule="panels" tab="distribution"><DischargeRefund panel /></PermissionGuard>} />
      <Route path="clinic/panels/provisional-bill"  element={<PermissionGuard module="clinic" subModule="panels" tab="provisional-bill"><ProvisionalBill panel /></PermissionGuard>} />
      <Route path="clinic/panels/billing"           element={<PermissionGuard module="clinic" subModule="panels" tab="billing"><PanelBilling /></PermissionGuard>} />
      <Route path="clinic/panels/lab-billing"       element={<PermissionGuard module="clinic" subModule="panels" tab="lab-billing"><PanelLabBilling /></PermissionGuard>} />
      <Route path="clinic/panels/lab-parameters"    element={<PermissionGuard module="clinic" subModule="panels" tab="lab-parameters"><PanelLabParameters /></PermissionGuard>} />
      <Route path="clinic/reports/medicine-issuance" element={<PermissionGuard module="clinic" subModule="reports" tab="medicine-issuance"><MedicineIssuanceFilter /></PermissionGuard>} />
      <Route path="clinic/reports/medicine-issuance/view"     element={<PermissionGuard module="clinic" subModule="reports"><MedicineIssuanceTransaction /></PermissionGuard>} />
      <Route path="clinic/panels/medicine-issuance-txn" element={<Navigate to="/clinic/reports/medicine-issuance" replace />} />
      <Route path="clinic/panels/cheque-received"   element={<PermissionGuard module="clinic" subModule="panels" tab="cheque-received"><PanelChequeReceived /></PermissionGuard>} />
      <Route path="clinic/panels/cheques-report"    element={<PermissionGuard module="clinic" subModule="panels" tab="cheques-report"><PanelChequesFilter /></PermissionGuard>} />
      <Route path="clinic/panels/cheques-report/view" element={<PermissionGuard module="clinic" subModule="panels"><PanelChequesReport /></PermissionGuard>} />
      <Route path="clinic/panels/cheque-posting-report" element={<PermissionGuard module="clinic" subModule="panels" tab="cheque-posting-report"><PanelChequePostingFilter /></PermissionGuard>} />
      <Route path="clinic/panels/cheque-posting-report/view" element={<PermissionGuard module="clinic" subModule="panels"><PanelChequePostingReport /></PermissionGuard>} />
      <Route path="clinic/panels/medicine-report"   element={<PermissionGuard module="clinic" subModule="panels" tab="medicine-report"><MedicineReportFilter /></PermissionGuard>} />
      <Route path="clinic/panels/medicine-report/view" element={<PermissionGuard module="clinic" subModule="panels"><MedicineReport /></PermissionGuard>} />
      <Route path="clinic/panels/opd-admit-report"  element={<PermissionGuard module="clinic" subModule="panels" tab="opd-admit-report"><OpdAdmitReportFilter /></PermissionGuard>} />
      <Route path="clinic/panels/reprint" element={<PermissionGuard module="clinic" subModule="panels" tab="reprint"><PanelReprint /></PermissionGuard>} />
      <Route path="clinic/panels/opd-admit-report/view" element={<PermissionGuard module="clinic" subModule="panels"><OpdAdmitReport /></PermissionGuard>} />
      <Route path="clinic/panels/slip-transfer" element={<PermissionGuard module="clinic" subModule="panels" tab="slip-transfer"><PanelSlipTransfer /></PermissionGuard>} />
      <Route path="clinic/panels/opd-file-reopen" element={<AdminRoute power="opd-file-reopen"><PanelOpdFileReopen /></AdminRoute>} />
      <Route path="clinic/panels/opd-status-history" element={<PermissionGuard module="clinic" subModule="panels" tab="opd-status-history"><OpdStatusHistoryFilter /></PermissionGuard>} />
      <Route path="clinic/panels/opd-status-history/view" element={<PermissionGuard module="clinic" subModule="panels"><OpdStatusHistoryReport /></PermissionGuard>} />
      <Route path="clinic/panels/doctor-wise-statement" element={<PermissionGuard module="clinic" subModule="panels" tab="doctor-wise-statement"><DoctorWiseStatementFilter /></PermissionGuard>} />
      <Route path="clinic/panels/doctor-wise-statement/view" element={<PermissionGuard module="clinic" subModule="panels"><DoctorWiseStatement /></PermissionGuard>} />

      {/* ── Clinic Reports ── */}
      <Route path="clinic/reports/patients-list"                  element={<PermissionGuard module="clinic" subModule="reports" tab="patients-list"><PatientsListFilter /></PermissionGuard>} />
      <Route path="clinic/reports/patients-list/view"             element={<PermissionGuard module="clinic" subModule="reports"><PatientsListReport /></PermissionGuard>} />
      <Route path="clinic/reports/consultant-wise"                element={<PermissionGuard module="clinic" subModule="reports" tab="consultant-wise"><ConsultantWiseFilter /></PermissionGuard>} />
      <Route path="clinic/reports/consultant-wise/view"           element={<PermissionGuard module="clinic" subModule="reports"><ConsultantWiseReport /></PermissionGuard>} />
      <Route path="clinic/reports/death-certificate"              element={<PermissionGuard module="clinic" subModule="reports" tab="death-certificate"><DeathCertificateFilter /></PermissionGuard>} />
      <Route path="clinic/reports/death-certificate/view"         element={<PermissionGuard module="clinic" subModule="reports"><DeathCertificateReport /></PermissionGuard>} />
      <Route path="clinic/reports/reprint"                        element={<PermissionGuard module="clinic" subModule="reports" tab="reprint"><ReprintFilter /></PermissionGuard>} />
      <Route path="clinic/reports/form-reprint"                   element={<PermissionGuard module="clinic" subModule="reports" tab="form-reprint"><FormReprint /></PermissionGuard>} />
      <Route path="clinic/reports/discharge-certificate"          element={<PermissionGuard module="clinic" subModule="reports" tab="discharge-certificate"><DischargeCertificateFilter /></PermissionGuard>} />
      <Route path="clinic/reports/discharge-certificate/view"     element={<PermissionGuard module="clinic" subModule="reports"><DischargeCertificateReport /></PermissionGuard>} />
      <Route path="clinic/reports/antenatal"                      element={<PermissionGuard module="clinic" subModule="reports" tab="antenatal"><AntenatalReportFilter /></PermissionGuard>} />
      <Route path="clinic/reports/antenatal/view"                 element={<PermissionGuard module="clinic" subModule="reports"><AntenatalReport /></PermissionGuard>} />
      <Route path="clinic/reports/consultant-rates"               element={<PermissionGuard module="clinic" subModule="reports" tab="consultant-rates"><ConsultantRates /></PermissionGuard>} />
      <Route path="clinic/reports/consultant-statement"           element={<PermissionGuard module="clinic" subModule="reports" tab="consultant-statement"><ConsultantStatementFilter /></PermissionGuard>} />
      <Route path="clinic/reports/consultant-statement/view"      element={<PermissionGuard module="clinic" subModule="reports"><ConsultantStatementReport /></PermissionGuard>} />
      <Route path="clinic/reports/department-performance"         element={<PermissionGuard module="clinic" subModule="reports" tab="departmental-performance"><DepartmentDoctorPerformanceFilter title="Departmental Performance" /></PermissionGuard>} />
      <Route path="clinic/reports/doctor-departmental-performance" element={<PermissionGuard module="clinic" subModule="reports" tab="doctor-departmental-performance"><DepartmentDoctorPerformanceFilter title="Doctor Departmental Performance" /></PermissionGuard>} />
      <Route path="clinic/reports/department-doctor-performance/view" element={<PermissionGuard module="clinic" subModule="reports"><DepartmentDoctorPerformanceReport /></PermissionGuard>} />
      <Route path="clinic/reports/admission-wise"                 element={<PermissionGuard module="clinic" subModule="reports" tab="admission-wise"><AdmissionWiseFilter /></PermissionGuard>} />
      <Route path="clinic/reports/admission-wise/view"            element={<PermissionGuard module="clinic" subModule="reports"><AdmissionWiseReport /></PermissionGuard>} />
      <Route path="clinic/reports/ot-register"                    element={<PermissionGuard module="clinic" subModule="reports" tab="ot-register"><OtRegisterFilter /></PermissionGuard>} />
      <Route path="clinic/reports/ot-register/view"               element={<PermissionGuard module="clinic" subModule="reports"><OtRegisterReport /></PermissionGuard>} />
      <Route path="clinic/reports/birth-certificate"              element={<PermissionGuard module="clinic" subModule="reports" tab="birth-certificate"><BirthCertificateFilter /></PermissionGuard>} />
      <Route path="clinic/reports/birth-certificate/view"         element={<PermissionGuard module="clinic" subModule="reports"><BirthCertificateReport /></PermissionGuard>} />
      <Route path="clinic/reports/appointment"                    element={<PermissionGuard module="clinic" subModule="reports" tab="appointment"><AppointmentFilter /></PermissionGuard>} />
      <Route path="clinic/reports/appointment/view"               element={<PermissionGuard module="clinic" subModule="reports"><AppointmentReport /></PermissionGuard>} />
      <Route path="clinic/reports/department-patients"            element={<PermissionGuard module="clinic" subModule="reports" tab="department-patients"><DepartmentPatientsFilter /></PermissionGuard>} />
      <Route path="clinic/reports/department-patients/view"       element={<PermissionGuard module="clinic" subModule="reports"><DepartmentPatientsReport /></PermissionGuard>} />
      <Route path="clinic/reports/user-date-summary"              element={<PermissionGuard module="clinic" subModule="reports" tab="user-date-summary"><UserDateSummaryFilter /></PermissionGuard>} />
      <Route path="clinic/reports/user-date-summary/view"         element={<PermissionGuard module="clinic" subModule="reports"><UserDateSummaryReport /></PermissionGuard>} />
      <Route path="clinic/reports/handover-report"                element={<PermissionGuard module="clinic" subModule="reports" tab="handover-report"><HandoverReportFilter /></PermissionGuard>} />
      <Route path="clinic/reports/handover-report/view"           element={<PermissionGuard module="clinic" subModule="reports" tab="handover-report"><HandoverReport /></PermissionGuard>} />
      <Route path="clinic/reports/admission-status-change"        element={<PermissionGuard module="clinic" subModule="reports" tab="admission-status-change"><AdmissionStatusChangeFilter /></PermissionGuard>} />
      <Route path="clinic/reports/admission-status-change/view"   element={<PermissionGuard module="clinic" subModule="reports"><AdmissionStatusChangeReport /></PermissionGuard>} />
      <Route path="clinic/reports/status-change-history"          element={<PermissionGuard module="clinic" subModule="reports" tab="status-change-history"><AdmissionStatusChangeHistoryFilter /></PermissionGuard>} />
      <Route path="clinic/reports/status-change-history/view"     element={<PermissionGuard module="clinic" subModule="reports"><AdmissionStatusChangeHistoryReport /></PermissionGuard>} />
      <Route path="clinic/reports/medicine-list"                  element={<PermissionGuard module="clinic" subModule="reports" tab="medicine-list"><MedicineListFilter /></PermissionGuard>} />
      <Route path="clinic/reports/medicine-list/view"             element={<PermissionGuard module="clinic" subModule="reports"><MedicineListReport /></PermissionGuard>} />
      <Route path="clinic/reports/ward-wise-bill"                 element={<PermissionGuard module="clinic" subModule="reports" tab="ward-wise-bill"><WardWiseBillFilter /></PermissionGuard>} />
      <Route path="clinic/reports/ward-wise-bill/view"            element={<PermissionGuard module="clinic" subModule="reports"><WardWiseBillReport /></PermissionGuard>} />
      <Route path="clinic/reports/statement-of-surgery"           element={<PermissionGuard module="clinic" subModule="reports" tab="statement-of-surgery"><StatementOfSurgeryFilter /></PermissionGuard>} />
      <Route path="clinic/reports/statement-of-surgery/view"      element={<PermissionGuard module="clinic" subModule="reports"><StatementOfSurgeryReport /></PermissionGuard>} />
      <Route path="clinic/reports/status-wise-admission"          element={<PermissionGuard module="clinic" subModule="reports" tab="status-wise-admission"><StatusWiseAdmissionFilter /></PermissionGuard>} />
      <Route path="clinic/reports/status-wise-admission/view"     element={<PermissionGuard module="clinic" subModule="reports"><StatusWiseAdmissionReport /></PermissionGuard>} />
      <Route path="clinic/reports/admission-distribution"         element={<PermissionGuard module="clinic" subModule="reports" tab="admission-distribution"><AdmissionDistributionFilter /></PermissionGuard>} />
      <Route path="clinic/reports/admission-distribution/view"    element={<PermissionGuard module="clinic" subModule="reports"><AdmissionDistributionReport /></PermissionGuard>} />
      <Route path="clinic/reports/ward-wise-payment-distribution" element={<PermissionGuard module="clinic" subModule="reports" tab="ward-wise-payment-distribution"><WardWisePaymentDistributionFilter /></PermissionGuard>} />
      <Route path="clinic/reports/ward-wise-payment-distribution/view" element={<PermissionGuard module="clinic" subModule="reports"><WardWisePaymentDistributionReport /></PermissionGuard>} />
      <Route path="clinic/reports/department-monthly-comparison"  element={<PermissionGuard module="clinic" subModule="reports" tab="department-monthly-comparison"><DepartmentMonthlyComparisonFilter /></PermissionGuard>} />
      <Route path="clinic/reports/department-monthly-comparison/view" element={<PermissionGuard module="clinic" subModule="reports"><DepartmentMonthlyComparisonReport /></PermissionGuard>} />
      <Route path="clinic/reports/cancel-refund-history"          element={<PermissionGuard module="clinic" subModule="reports" tab="cancel-refund-history"><CancelRefundHistoryFilter /></PermissionGuard>} />
      <Route path="clinic/reports/cancel-refund-history/view"     element={<PermissionGuard module="clinic" subModule="reports"><CancelRefundHistoryReport /></PermissionGuard>} />
      <Route path="clinic/reports/doctor-schedule"                 element={<PermissionGuard module="clinic" subModule="reports" tab="doctor-schedule"><DoctorScheduleFilter /></PermissionGuard>} />
      <Route path="clinic/reports/doctor-schedule/view"            element={<PermissionGuard module="clinic" subModule="reports"><DoctorScheduleReport /></PermissionGuard>} />
      <Route path="clinic/reports/general-payment"                 element={<PermissionGuard module="clinic" subModule="reports" tab="general-payment"><GeneralPaymentFilter /></PermissionGuard>} />
      <Route path="clinic/reports/general-payment/view"            element={<PermissionGuard module="clinic" subModule="reports"><GeneralPaymentReport /></PermissionGuard>} />
      <Route path="clinic/reports/cash-pending"                    element={<PermissionGuard module="clinic" subModule="reports" tab="cash-pending-report"><CashPendingReportFilter /></PermissionGuard>} />
      <Route path="clinic/reports/cash-pending/view"               element={<PermissionGuard module="clinic" subModule="reports" tab="cash-pending-report"><CashPendingReport /></PermissionGuard>} />
      <Route path="clinic/reports/credit-pending"                  element={<PermissionGuard module="clinic" subModule="reports" tab="credit-pending-report"><CreditPendingReportFilter /></PermissionGuard>} />
      <Route path="clinic/reports/credit-pending/view"             element={<PermissionGuard module="clinic" subModule="reports" tab="credit-pending-report"><CreditPendingReport /></PermissionGuard>} />

      {/* ── Clinic Inquiries ── */}
      <Route path="clinic/inquiries/revenue-dashboard" element={<PermissionGuard module="clinic" subModule="inquiries" tab="revenue-dashboard"><RevenueDashboard /></PermissionGuard>} />
      <Route path="clinic/inquiries/patient-documents" element={<PermissionGuard module="clinic" subModule="inquiries" tab="patient-documents"><PatientDocumentsReport /></PermissionGuard>} />
      <Route path="clinic/inquiries/patient-search" element={<PermissionGuard module="clinic" subModule="inquiries" tab="patient-search"><PatientSearchFilter /></PermissionGuard>} />
      <Route path="clinic/inquiries/patient-search/view" element={<PermissionGuard module="clinic" subModule="inquiries" tab="patient-search"><PatientSearchReport /></PermissionGuard>} />

      {/* ── Clinic Transactions ── */}
      <Route path="clinic/transactions/receive-balance-slip"        element={<PermissionGuard module="clinic" subModule="transactions" tab="receive-balance-slip"><ReceiveBalanceSlip /></PermissionGuard>} />
      <Route path="clinic/transactions/cancel-slip"                 element={<PermissionGuard module="clinic" subModule="transactions" tab="cancel-slip"><CancelSlip /></PermissionGuard>} />
      <Route path="clinic/transactions/slip-refund"                 element={<PermissionGuard module="clinic" subModule="transactions" tab="slip-refund"><SlipRefund /></PermissionGuard>} />
      <Route path="clinic/transactions/slip-adjustment"             element={<PermissionGuard module="clinic" subModule="transactions" tab="slip-adjustment"><SlipAdjustment /></PermissionGuard>} />
      <Route path="clinic/transactions/slip-transfer"               element={<PermissionGuard module="clinic" subModule="transactions" tab="slip-transfer"><SlipTransfer /></PermissionGuard>} />
      <Route path="clinic/transactions/receiving-against-admission" element={<PermissionGuard module="clinic" subModule="transactions" tab="receiving-against-admission"><ReceivingAgainstAdmission /></PermissionGuard>} />
      <Route path="clinic/transactions/cash-pending" element={<PermissionGuard module="clinic" subModule="transactions" tab="cash-pending"><CashPendingTransaction /></PermissionGuard>} />
      {/* File & Month Status (owner, 2026-12-16): the Super Admin, or a user given the "File & Month Status" Admin option (2026-12-18). */}
      <Route path="clinic/transactions/month-status" element={<AdminRoute power="month-status"><MonthStatus /></AdminRoute>} />
      <Route path="clinic/transactions/credit-pending" element={<PermissionGuard module="clinic" subModule="transactions" tab="credit-pending"><CreditPendingTransaction /></PermissionGuard>} />
      <Route path="clinic/transactions/discount-refund-admission"   element={<PermissionGuard module="clinic" subModule="transactions" tab="discount-refund-admission"><DiscountRefundAdmission /></PermissionGuard>} />
      <Route path="clinic/transactions/ot-register"                 element={<PermissionGuard module="clinic" subModule="transactions" tab="ot-register"><OtRegister /></PermissionGuard>} />
      <Route path="clinic/transactions/handover"                    element={<PermissionGuard module="clinic" subModule="transactions" tab="handover"><Handover /></PermissionGuard>} />
      <Route path="clinic/transactions/reserved-numbers" element={<PermissionGuard module="clinic" subModule="transactions" tab="reserved-numbers"><ReservedNumbers /></PermissionGuard>} />
      <Route path="clinic/transactions/reception-assets"             element={<PermissionGuard module="clinic" subModule="transactions" tab="reception-assets"><ReceptionAssets /></PermissionGuard>} />
      <Route path="clinic/transactions/birth-certificate"           element={<PermissionGuard module="clinic" subModule="transactions" tab="birth-certificate"><BirthCertificate /></PermissionGuard>} />
      <Route path="clinic/transactions/appointment"                 element={<PermissionGuard module="clinic" subModule="transactions" tab="appointment"><Appointment /></PermissionGuard>} />
      <Route path="clinic/transactions/admission-adjustment"        element={<PermissionGuard module="clinic" subModule="transactions" tab="admission-adjustment"><AdmissionAdjustment /></PermissionGuard>} />
      <Route path="clinic/transactions/admission-status-change"     element={<PermissionGuard module="clinic" subModule="transactions" tab="admission-status-change"><AdmissionStatusChange /></PermissionGuard>} />
      <Route path="clinic/transactions/pending-files"               element={<PermissionGuard module="clinic" subModule="transactions" tab="pending-files"><PendingFiles /></PermissionGuard>} />
      <Route path="clinic/transactions/bed-shifting"                element={<PermissionGuard module="clinic" subModule="transactions" tab="bed-shifting"><BedShifting /></PermissionGuard>} />
      <Route path="clinic/transactions/bed-status"                  element={<PermissionGuard module="clinic" subModule="transactions" tab="bed-status"><BedStatus /></PermissionGuard>} />
      <Route path="clinic/transactions/upload-patient-document"     element={<PermissionGuard module="clinic" subModule="transactions" tab="upload-patient-document"><UploadPatientDocument /></PermissionGuard>} />
      <Route path="clinic/transactions/surgery-information"         element={<PermissionGuard module="clinic" subModule="transactions" tab="surgery-information"><SurgeryInformation /></PermissionGuard>} />

      {/* ── Clinic Billing ── */}
      <Route path="clinic/billing/provisional-bill" element={<PermissionGuard module="clinic" subModule="billing" tab="provisional-bill"><ProvisionalBill /></PermissionGuard>} />
      <Route path="clinic/discharge-refund"         element={<PermissionGuard module="clinic" subModule="billing" tab="discharge-refund"><DischargeRefund /></PermissionGuard>} />

      {/* ── Clinic Parameters (ungrouped) ── */}
      <Route path="clinic/parameters/document-types"  element={<PermissionGuard module="clinic" subModule="document-types"><ClinicDocumentTypePage /></PermissionGuard>} />
      <Route path="clinic/parameters/discharge-types" element={<PermissionGuard module="clinic" subModule="discharge-types"><ClinicDischargeTypePage /></PermissionGuard>} />
      <Route path="clinic/parameters/shift"           element={<PermissionGuard module="clinic" subModule="shift"><ClinicShiftPage /></PermissionGuard>} />
      <Route path="clinic/parameters/credit-card"     element={<PermissionGuard module="clinic" subModule="credit-card"><ClinicCreditCardConfigPage /></PermissionGuard>} />

      <Route path="coming-soon" element={<ComingSoon />} />
      <Route path="*" element={<Navigate to="/dashboard" replace />} />
    </Routes>
  );
}
