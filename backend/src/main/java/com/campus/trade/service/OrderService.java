package com.campus.trade.service;

import com.campus.trade.dto.OrderRequest;
import com.campus.trade.dto.OrderResponse;
import com.campus.trade.entity.Address;
import com.campus.trade.entity.Goods;
import com.campus.trade.entity.GoodsOrder;
import com.campus.trade.entity.SysUser;
import com.campus.trade.enums.GoodsStatus;
import com.campus.trade.enums.OrderStatus;
import com.campus.trade.enums.Role;
import com.campus.trade.repository.AddressRepository;
import com.campus.trade.repository.GoodsOrderRepository;
import com.campus.trade.repository.GoodsRepository;
import com.campus.trade.repository.SysUserRepository;
import com.campus.trade.security.CurrentUser;
import lombok.RequiredArgsConstructor;
import org.springframework.security.core.context.SecurityContextHolder;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.time.LocalDateTime;
import java.time.format.DateTimeFormatter;
import java.util.List;

@Service
@RequiredArgsConstructor
public class OrderService {

    private final GoodsOrderRepository orderRepository;
    private final GoodsRepository goodsRepository;
    private final AddressRepository addressRepository;
    private final SysUserRepository sysUserRepository;
    private final PlatformNotificationService platformNotificationService;

    @Transactional
    public OrderResponse createOrder(OrderRequest request) {
        CurrentUser currentUser = getCurrentUser();

        if (currentUser.role() != Role.USER) {
            throw new IllegalArgumentException("Only users can create orders.");
        }

        Goods goods = goodsRepository.findById(request.goodsId())
                .orElseThrow(() -> new IllegalArgumentException("Goods not found."));

        if (goods.getStatus() != GoodsStatus.ON_SALE) {
            throw new IllegalStateException("Only on-sale goods can be ordered.");
        }

        if (Boolean.TRUE.equals(goods.getSellerHidden())) {
            throw new IllegalStateException("Goods is not available.");
        }

        if (goods.getSellerId().equals(currentUser.id())) {
            throw new IllegalStateException("You cannot order your own goods.");
        }

        boolean hasActiveOrder = orderRepository
                .findByGoodsIdAndStatusNot(goods.getId(), OrderStatus.CANCELLED)
                .isPresent();

        if (hasActiveOrder) {
            throw new IllegalStateException("Goods already has an active order.");
        }

        Address address = addressRepository.findById(request.addressId())
                .orElseThrow(() -> new IllegalArgumentException("Address not found."));

        if (!address.getUserId().equals(currentUser.id())) {
            throw new IllegalArgumentException("You can only use your own address.");
        }

        GoodsOrder order = new GoodsOrder();
        order.setOrderNo(generateOrderNo());
        order.setGoodsId(goods.getId());
        order.setBuyerId(currentUser.id());
        order.setSellerId(goods.getSellerId());
        order.setAddressId(address.getId());
        order.setAmount(goods.getPrice());
        order.setStatus(OrderStatus.WAIT_SELLER_CONFIRM);
        order.setReceiverName(address.getFullName());
        order.setReceiverPhone(address.getPhone());
        order.setReceiverAddress(formatAddress(address));
        order.setBuyerHidden(false);
        order.setSellerHidden(false);

        goods.setStatus(GoodsStatus.RESERVED);

        GoodsOrder savedOrder =
                orderRepository.save(order);

        goodsRepository.save(goods);

        platformNotificationService
                .notifyOrderCreated(savedOrder);

        return toResponse(savedOrder);
    }

    @Transactional
    public OrderResponse confirmOrderBySeller(Long id) {
        CurrentUser currentUser = getCurrentUser();

        if (currentUser.role() != Role.USER) {
            throw new IllegalArgumentException("Only users can confirm orders.");
        }

        GoodsOrder order = findOrderOrThrow(id);

        if (!order.getSellerId().equals(currentUser.id())) {
            throw new IllegalArgumentException("Only the seller can confirm this order.");
        }

        if (order.getStatus() != OrderStatus.WAIT_SELLER_CONFIRM) {
            throw new IllegalStateException("Only waiting seller confirmation orders can be confirmed.");
        }

        Goods goods = goodsRepository.findById(order.getGoodsId())
                .orElseThrow(() -> new IllegalArgumentException("Goods not found."));

        order.setStatus(OrderStatus.WAIT_DELIVERY);
        goods.setStatus(GoodsStatus.SOLD);

        goodsRepository.save(goods);
        GoodsOrder savedOrder = orderRepository.save(order);

        return toResponse(savedOrder);
    }

    @Transactional
    public OrderResponse confirmDeliveryBySeller(Long id) {
        CurrentUser currentUser = getCurrentUser();

        if (currentUser.role() != Role.USER) {
            throw new IllegalArgumentException("Only users can confirm delivery.");
        }

        GoodsOrder order = findOrderOrThrow(id);

        if (!order.getSellerId().equals(currentUser.id())) {
            throw new IllegalArgumentException("Only the seller can confirm delivery.");
        }

        if (order.getStatus() != OrderStatus.WAIT_DELIVERY) {
            throw new IllegalStateException("Only waiting delivery orders can be delivered.");
        }

        order.setStatus(OrderStatus.WAIT_RECEIVE);

        GoodsOrder savedOrder = orderRepository.save(order);
        return toResponse(savedOrder);
    }

    @Transactional
    public OrderResponse confirmReceiptByBuyer(
            Long id
    ) {
        CurrentUser currentUser = getCurrentUser();

        if (currentUser.role() != Role.USER) {
            throw new IllegalArgumentException(
                    "Only users can confirm receipt."
            );
        }

        GoodsOrder order = findOrderOrThrow(id);

        if (
                !order.getBuyerId()
                        .equals(currentUser.id())
        ) {
            throw new IllegalArgumentException(
                    "Only the buyer can confirm receipt."
            );
        }

        if (
                order.getStatus() !=
                        OrderStatus.WAIT_RECEIVE
        ) {
            throw new IllegalStateException(
                    "Only waiting receive orders can be completed."
            );
        }

        OrderStatus previousStatus =
                order.getStatus();

        order.setStatus(OrderStatus.FINISHED);

        GoodsOrder savedOrder =
                orderRepository.save(order);

        if (
                previousStatus != OrderStatus.FINISHED &&
                        savedOrder.getStatus() ==
                                OrderStatus.FINISHED
        ) {
            platformNotificationService
                    .notifyOrderCompleted(savedOrder);
        }

        return toResponse(savedOrder);
    }

    @Transactional
    public OrderResponse cancelOrder(Long id) {
        CurrentUser currentUser = getCurrentUser();

        if (currentUser.role() != Role.USER) {
            throw new IllegalArgumentException("Only users can cancel orders.");
        }

        GoodsOrder order = findOrderOrThrow(id);

        boolean isBuyer = order.getBuyerId().equals(currentUser.id());
        boolean isSeller = order.getSellerId().equals(currentUser.id());

        if (!isBuyer && !isSeller) {
            throw new IllegalArgumentException("Only buyer or seller can cancel this order.");
        }

        if (order.getStatus() == OrderStatus.FINISHED) {
            throw new IllegalStateException("Finished orders cannot be cancelled.");
        }

        if (order.getStatus() == OrderStatus.CANCELLED) {
            return toResponse(order);
        }

        if (order.getStatus() == OrderStatus.WAIT_RECEIVE) {
            throw new IllegalStateException("Delivered orders cannot be cancelled.");
        }

        Goods goods = goodsRepository.findById(order.getGoodsId())
                .orElseThrow(() -> new IllegalArgumentException("Goods not found."));

        order.setStatus(OrderStatus.CANCELLED);

        if (!Boolean.TRUE.equals(goods.getSellerHidden())) {
            goods.setStatus(GoodsStatus.ON_SALE);
        }

        goodsRepository.save(goods);
        GoodsOrder savedOrder = orderRepository.save(order);

        return toResponse(savedOrder);
    }

    @Transactional
    public void hideOrderRecord(Long id) {
        CurrentUser currentUser = getCurrentUser();

        if (currentUser.role() != Role.USER) {
            throw new IllegalArgumentException("Only users can delete order records.");
        }

        GoodsOrder order = findOrderOrThrow(id);

        boolean isBuyer = order.getBuyerId().equals(currentUser.id());
        boolean isSeller = order.getSellerId().equals(currentUser.id());

        if (!isBuyer && !isSeller) {
            throw new IllegalArgumentException("Order not found.");
        }

        if (order.getStatus() != OrderStatus.FINISHED && order.getStatus() != OrderStatus.CANCELLED) {
            throw new IllegalStateException("Only finished or cancelled orders can be deleted.");
        }

        if (isBuyer) {
            order.setBuyerHidden(true);
        }

        if (isSeller) {
            order.setSellerHidden(true);
        }

        orderRepository.save(order);
    }

    public List<OrderResponse> listMyBuyOrders() {
        CurrentUser currentUser = getCurrentUser();

        if (currentUser.role() != Role.USER) {
            throw new IllegalArgumentException("Only users can view buy orders.");
        }

        return orderRepository.findByBuyerIdAndBuyerHiddenFalseOrderByUpdatedAtDescIdDesc(currentUser.id())
                .stream()
                .map(this::toResponse)
                .toList();
    }

    public List<OrderResponse> listMySellOrders() {
        CurrentUser currentUser = getCurrentUser();

        if (currentUser.role() != Role.USER) {
            throw new IllegalArgumentException("Only users can view sell orders.");
        }

        return orderRepository.findBySellerIdAndSellerHiddenFalseOrderByUpdatedAtDescIdDesc(currentUser.id())
                .stream()
                .map(this::toResponse)
                .toList();
    }

    public List<OrderResponse> listAllOrdersForAdmin() {
        return orderRepository.findAllByOrderByUpdatedAtDescIdDesc()
                .stream()
                .map(this::toResponse)
                .toList();
    }

    public OrderResponse getOrderDetail(Long id) {
        CurrentUser currentUser = getCurrentUser();

        if (currentUser.role() != Role.USER) {
            throw new IllegalArgumentException("Only users can view order detail.");
        }

        GoodsOrder order = findOrderOrThrow(id);

        boolean isBuyer = order.getBuyerId().equals(currentUser.id());
        boolean isSeller = order.getSellerId().equals(currentUser.id());

        if (!isBuyer && !isSeller) {
            throw new IllegalArgumentException("Order not found.");
        }

        return toResponse(order);
    }

    public OrderResponse getOrderDetailForAdmin(Long id) {
        GoodsOrder order = findOrderOrThrow(id);
        return toResponse(order);
    }

    private String generateOrderNo() {
        return "ORD" + LocalDateTime.now().format(DateTimeFormatter.ofPattern("yyyyMMddHHmmssSSS"));
    }

    private String formatAddress(Address address) {
        String line2 = address.getAddressLine2() == null || address.getAddressLine2().isBlank()
                ? ""
                : address.getAddressLine2() + ", ";

        return address.getAddressLine1()
                + ", "
                + line2
                + address.getSuburb().toUpperCase()
                + " "
                + address.getState().toUpperCase()
                + " "
                + address.getPostcode()
                + ", "
                + address.getCountry();
    }

    private OrderResponse toResponse(GoodsOrder order) {
        Goods goods = goodsRepository.findById(order.getGoodsId()).orElse(null);

        String goodsTitle = goods == null ? "-" : goods.getTitle();
        String goodsImage = goods == null ? "" : goods.getMainImage();

        String buyerName = sysUserRepository.findById(order.getBuyerId())
                .map(SysUser::getUsername)
                .orElse("-");

        String sellerName = sysUserRepository.findById(order.getSellerId())
                .map(SysUser::getUsername)
                .orElse("-");

        return new OrderResponse(
                order.getId(),
                order.getOrderNo(),
                order.getGoodsId(),
                goodsTitle,
                goodsImage,
                order.getBuyerId(),
                buyerName,
                order.getSellerId(),
                sellerName,
                order.getAddressId(),
                order.getAmount(),
                order.getStatus(),
                order.getReceiverName(),
                order.getReceiverPhone(),
                order.getReceiverAddress(),
                order.getBuyerHidden(),
                order.getSellerHidden(),
                order.getCreatedAt(),
                order.getUpdatedAt()
        );
    }

    private CurrentUser getCurrentUser() {
        Object principal = SecurityContextHolder
                .getContext()
                .getAuthentication()
                .getPrincipal();

        if (!(principal instanceof CurrentUser currentUser)) {
            throw new IllegalStateException("Current user is not authenticated.");
        }

        return currentUser;
    }

    private GoodsOrder findOrderOrThrow(Long id) {
        return orderRepository.findById(id)
                .orElseThrow(() -> new IllegalArgumentException("Order not found."));
    }
}
