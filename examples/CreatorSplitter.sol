// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

/**
 * Split a PHERA launch's creator fee between your platform and the person who created the token.
 *
 * WHY THIS EXISTS. A PHERA launch names ONE `creator`, and that address receives the creator share of every
 * trade for the life of the token — up to 1.90% depending on the fee split chosen at creation. If your
 * launchpad puts its own wallet there, the user who created the token earns nothing; if it puts the user's,
 * your platform earns nothing. There is no third option in the protocol.
 *
 * So put a CONTRACT there. `CreatorRevenueDistributor.claim(token, recipient)` pays whoever calls it, which
 * means a contract can be the creator and divide what it receives. That is how a launchpad built on the PHERA
 * SDK earns from every token it mints, without PHERA changing anything.
 *
 * WHAT PHERA TAKES REGARDLESS: a flat 0.10% of every trade, fixed in the deployed contracts. Neither you nor
 * PHERA can redirect it. Everything above that is yours to divide here.
 *
 * DEPLOY ONE PER LAUNCH, with the token's real creator as `user`. Pass its address as `creator` in
 * `createLaunch`, and the split applies for as long as the token trades.
 *
 * THIS CONTRACT IS AN EXAMPLE AND IS NOT AUDITED. It is deliberately small enough to read in full. It holds
 * no funds between calls, has no owner and no upgrade path: `release` pulls what has accrued and pays it out
 * in the same transaction, so there is never a balance for a defect to lose.
 */
interface ICreatorRevenueDistributor {
    function claim(address token, address recipient) external returns (uint256 amount);
    function claimable(address creator, address token) external view returns (uint256);
}

interface IERC20 {
    function transfer(address to, uint256 amount) external returns (bool);
    function balanceOf(address account) external view returns (uint256);
}

contract CreatorSplitter {
    /// @notice PHERA's distributor, where the creator share accrues. Immutable: nothing may redirect it.
    ICreatorRevenueDistributor public immutable distributor;
    /// @notice The person who created the token.
    address public immutable user;
    /// @notice The launchpad operator.
    address public immutable platform;
    /// @notice The platform's cut, in basis points of the creator share. 3000 = 30%.
    uint16 public immutable platformBps;

    error InvalidAddress();
    error InvalidShare();
    error NothingToRelease();
    error TransferFailed();

    event Released(address indexed token, uint256 toUser, uint256 toPlatform);

    constructor(address distributor_, address user_, address platform_, uint16 platformBps_) {
        if (distributor_ == address(0) || user_ == address(0) || platform_ == address(0)) revert InvalidAddress();
        // 10000 bps would leave the token's creator with nothing; refuse it here rather than let a typo ship.
        if (platformBps_ >= 10_000) revert InvalidShare();
        distributor = ICreatorRevenueDistributor(distributor_);
        user = user_;
        platform = platform_;
        platformBps = platformBps_;
    }

    /// @notice What this splitter can release right now, in `token`.
    function claimable(address token) external view returns (uint256) {
        return distributor.claimable(address(this), token);
    }

    /**
     * @notice Pull the accrued creator share and pay both sides. Permissionless — anyone may trigger it, and
     *         the funds can only ever reach `user` and `platform`.
     * @dev The platform is paid the REMAINDER rather than a second rounded figure, so the two payouts always
     *      sum to exactly what was claimed and no dust can be stranded here.
     */
    function release(address token) external returns (uint256 userAmount, uint256 platformAmount) {
        if (token == address(0)) revert InvalidAddress();
        uint256 amount = distributor.claim(token, address(this));
        if (amount == 0) revert NothingToRelease();

        platformAmount = (amount * platformBps) / 10_000;
        userAmount = amount - platformAmount;

        if (userAmount != 0 && !IERC20(token).transfer(user, userAmount)) revert TransferFailed();
        if (platformAmount != 0 && !IERC20(token).transfer(platform, platformAmount)) revert TransferFailed();

        emit Released(token, userAmount, platformAmount);
    }

    /**
     * @notice Sweep tokens sent here directly, by anyone, to the two parties on the same split.
     * @dev Not a rescue with a privileged recipient: the destinations are the immutable pair set at
     *      construction, so this cannot become a way for one side to take the other's money.
     */
    function sweep(address token) external returns (uint256 userAmount, uint256 platformAmount) {
        uint256 amount = IERC20(token).balanceOf(address(this));
        if (amount == 0) revert NothingToRelease();
        platformAmount = (amount * platformBps) / 10_000;
        userAmount = amount - platformAmount;
        if (userAmount != 0 && !IERC20(token).transfer(user, userAmount)) revert TransferFailed();
        if (platformAmount != 0 && !IERC20(token).transfer(platform, platformAmount)) revert TransferFailed();
        emit Released(token, userAmount, platformAmount);
    }
}
