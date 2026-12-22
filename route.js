
// route.js - Complete with all your routes
const express = require('express');
const path = require('path');
const fs = require('fs');
const router = express.Router();
const requireAuth = require("./middleware/authMiddleware.js");
const rbacMiddleware = require("./middleware/rbac.js");
const vinRateLimiter = require("./middleware/vinRateLimiter.js");
const getUsers = require("./Dashboard/user-detail");
const ScanDetail = require("./Dashboard/Scan-detail");
const SpecialFunctions = require("./Dashboard/Special-Functions");
const ActuationsDetail = require("./Dashboard/actuations-detail");
const FaultUplodes = require("./Dashboard/FaultUplodes.js");
const getCoverage = require("./Dashboard/getCoverage.js");
const ActuationCommands = require("./Dashboard/ActuationCommands.js");
const CustomCommands = require("./Dashboard/CustomCommands.js");
const OdometerAPI = require("./Dashboard/OdometerAPI.js");
const SPFCommands = require("./Dashboard/SPFCommands.js");
const FetchMakeList = require("./Dashboard/FetchMakeList.js");
const VinDecoder = require("./Dashboard/VinDecoder.js");
const ModelList = require("./Dashboard/ModelList.js");
const fetch_coverage = require("./Dashboard/fetch_coverage.js");
const uplodeactivationcode = require("./Dashboard/UplodeActivationCode.js");
const CommandAPI = require("./Dashboard/CommandAPI.js");
const UpdatesCommands = require("./Dashboard/UpdatesCommands.js");
const LiveDataCommands = require("./Dashboard/LiveDataCommands.js");
const faultCodes = require("./Dashboard/faultCodes.js");
const faultCodesList = require("./Dashboard/faultCodesList.js");
const FaultCodeCauses = require("./Dashboard/FaultCodeCauses.js");
const FaultCodeSolutions = require("./Dashboard/FaultCodeSolutions.js");
const FaultCodeSymptoms = require("./Dashboard/FaultCodeSymptoms.js");


const LiveDateCommandsUplode = require("./Dashboard/LiveDateCommandsUplode.js");

// -------------------------------
// Router for file uploads (FaultUplodes exports a router)
// -------------------------------
// router.use('/FaultUplodes',requireAuth, rbacMiddleware, FaultUplodes);
router.use('/faultCodes', requireAuth, rbacMiddleware, faultCodes);
router.use('/uplodeactivationcode', requireAuth, rbacMiddleware, uplodeactivationcode);
router.use('/UpdatesCommands', requireAuth, rbacMiddleware, UpdatesCommands);
// router.use('/LiveDateCommandsUplode', requireAuth, rbacMiddleware, LiveDateCommandsUplode);
router.use('/LiveDateCommandsUplode', requireAuth, rbacMiddleware, LiveDateCommandsUplode);
// router.use('/UpdatesCommands', UpdatesCommands);


// -------------------------------
// Function Handlers (export functions directly)
// -------------------------------
const getActivationCodes = require("./Dashboard/ActivationCodes.js");
const userVehicles = require("./Dashboard/UserVehicles.js");
const faultCodeCoverage = require("./Dashboard/FaultCodeCoverage.js");

router.get('/users', requireAuth, rbacMiddleware, getUsers);
router.get('/ScanDetail', requireAuth, rbacMiddleware, ScanDetail);
router.get('/CommandAPI', requireAuth, rbacMiddleware, CommandAPI);
router.get('/SpecialFunctions', requireAuth, rbacMiddleware, SpecialFunctions);
router.get('/ActuationsDetail', requireAuth, rbacMiddleware, ActuationsDetail);
router.get('/getCoverage', requireAuth, rbacMiddleware, getCoverage);
router.get('/ActuationCommands', requireAuth, rbacMiddleware, ActuationCommands);
router.get('/CustomCommands', requireAuth, rbacMiddleware, CustomCommands);
router.get('/OdometerAPI', requireAuth, rbacMiddleware, OdometerAPI);
router.get('/SPFCommands', requireAuth, rbacMiddleware, SPFCommands);
router.get('/FetchMakeList', FetchMakeList);
router.get('/vin-decoder', vinRateLimiter, VinDecoder);
router.get('/ModelList', requireAuth, rbacMiddleware, ModelList);
router.get('/LiveDataCommands', requireAuth, rbacMiddleware, LiveDataCommands);
router.get('/faultCodesList', requireAuth, rbacMiddleware, faultCodesList);
router.get('/FaultCodeCauses', requireAuth, rbacMiddleware, FaultCodeCauses);
router.get('/FaultCodeSolutions', requireAuth, rbacMiddleware, FaultCodeSolutions);
router.get('/FaultCodeSymptoms', requireAuth, rbacMiddleware, FaultCodeSymptoms);
router.get('/activation-codes', requireAuth, rbacMiddleware, getActivationCodes);
router.get('/admin/user-vehicles', requireAuth, rbacMiddleware, userVehicles.getUserVehicles);
router.delete('/admin/user-vehicles/:id', requireAuth, rbacMiddleware, userVehicles.removeUserVehicle);
router.get('/admin/fault-coverage/summary', requireAuth, rbacMiddleware, faultCodeCoverage.getCoverageSummary);
router.get('/admin/fault-coverage/codes', requireAuth, rbacMiddleware, faultCodeCoverage.getCoverageCodes);
router.get('/admin/fault-coverage/top', requireAuth, rbacMiddleware, faultCodeCoverage.getTopCodes);
router.get('/fetch_coverage', fetch_coverage);





// Product Controller
const productsController = require("./Dashboard/ProductsController.js");

// Public Product APIs (for Website /shop)
router.get('/products', productsController.getPublicProducts);
router.get('/products/:idOrSlug', productsController.getPublicProductByIdOrSlug);

// Admin Product APIs (Protected for Dashboard)
router.get('/admin/products', requireAuth, productsController.getAdminProducts);
router.get('/admin/products/:id', requireAuth, productsController.getAdminProductById);
router.post('/admin/products', requireAuth, productsController.createProduct);
router.put('/admin/products/:id', requireAuth, productsController.updateProduct);
router.patch('/admin/products/:id/status', requireAuth, productsController.updateProductStatus);
router.post('/admin/products/upload-image', requireAuth, productsController.handleImageUpload);
router.delete('/admin/products/:id', requireAuth, productsController.deleteProduct);

// Blog Controller
const blogController = require("./Dashboard/BlogController.js");

// Public Blog APIs (for Website /blog & /blog/:slug)
router.get('/blogs', blogController.getPublicBlogs);
router.get('/blogs/:slug', blogController.getPublicBlogBySlug);

// Admin Blog APIs (Protected for Dashboard)
router.get('/admin/blogs', requireAuth, blogController.getAdminBlogs);
router.get('/admin/blogs/:id', requireAuth, blogController.getAdminBlogById);
router.post('/admin/blogs', requireAuth, blogController.createBlog);
router.put('/admin/blogs/:id', requireAuth, blogController.updateBlog);
router.patch('/admin/blogs/:id/publish', requireAuth, blogController.updateBlogPublishStatus);
router.delete('/admin/blogs/:id', requireAuth, blogController.deleteBlog);
router.post('/admin/blogs/upload-image', requireAuth, blogController.handleBlogImageUpload);

// Test route
router.get('/test', (req, res) => {
  res.json({ message: 'Server is working' });
});


const uploadsDir = path.join(__dirname, './uploads');
if (!fs.existsSync(uploadsDir)) {
  fs.mkdirSync(uploadsDir);
}

module.exports = router;